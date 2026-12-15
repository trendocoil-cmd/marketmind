import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError, assertTransition, canTransition, createLogger, resolveSpeaker, type ContentStatus, type JobPayloads, type ReelSceneJob } from "@marketmind/core";
import { prisma, type ContentItem, type ContentVersion, type MediaFile, type Prisma } from "@marketmind/db";
import { generateImages, hasRealProvider, pollPresenter, pollVideo, submitPresenter, submitVideo, synthesizeVoice } from "../ai/runtime";
import { assertBrandReady, loadBrandBrain, type BrandBrain } from "../agents/brand";
import { aspectFor, reviseContent, writePostCopy, writeReelScript, type PostCopy, type ReelScript } from "../agents/creative";
import { withAgentRun } from "../agents/run";
import { assertCanCreate, creditCost, getEntitlements, refundCredits } from "../entitlements";
import { dispatch } from "../jobs/dispatch";
import { mediaUrl, readMediaBytes, renderBrandCard, saveGenerated, saveUpload } from "../media";
import { composeReel, extractCover, mediaDuration, toPng, type ComposeScene } from "./compose";
import { notify } from "../notifications";
import { submitForApproval } from "./workflow";

/**
 * Production pipeline for posts and Reels. Status flow:
 * IDEA/DRAFT → GENERATING → (new version) → WAITING_APPROVAL. Failures → FAILED with a friendly lastError,
 * and any credits taken are refunded by the AI runtime.
 */
const log = createLogger("production");

export async function setStatus(item: Pick<ContentItem, "id" | "status">, to: ContentStatus, extra: Prisma.ContentItemUpdateInput = {}) {
  assertTransition(item.status as ContentStatus, to);
  // Optimistic concurrency: only move if nobody else moved it first.
  const res = await prisma.contentItem.updateMany({ where: { id: item.id, status: item.status }, data: { status: to, ...(extra as Prisma.ContentItemUpdateManyMutationInput) } });
  if (res.count === 0) throw new AppError("CONFLICT", "Content changed concurrently", { retryable: false });
}

async function latestVersion(contentItemId: string) {
  return prisma.contentVersion.findFirst({ where: { contentItemId }, orderBy: { number: "desc" }, include: { media: { include: { media: true }, orderBy: { position: "asc" } } } });
}

async function nextVersionNumber(contentItemId: string) {
  const v = await prisma.contentVersion.findFirst({ where: { contentItemId }, orderBy: { number: "desc" }, select: { number: true } });
  return (v?.number ?? 0) + 1;
}

/** Owner-uploaded media the agents can reuse (product photos first). */
async function brandMedia(businessId: string) {
  const assets = await prisma.brandAsset.findMany({
    where: { businessId, type: { in: ["PRODUCT_IMAGE", "BUSINESS_IMAGE", "VIDEO", "LOGO"] }, media: { deletedAt: null } },
    include: { media: true },
    orderBy: { createdAt: "desc" },
  });
  // Photos the owner uploaded straight to the media library (not filed as a brand asset) are real business photos too.
  // Logos and app icons are not photos: never use them as a post visual or a Reel scene.
  const biz = await prisma.business.findUnique({ where: { id: businessId }, select: { logoMediaId: true } });
  const filed = new Set([...assets.map((a) => a.mediaId), ...(biz?.logoMediaId ? [biz.logoMediaId] : [])]);
  const library = (await prisma.mediaFile.findMany({ where: { businessId, kind: "IMAGE", source: "UPLOADED", deletedAt: null }, orderBy: { createdAt: "desc" }, take: 40 }))
    .filter((m) => !filed.has(m.id) && !m.tags.some((t) => /logo|icon/i.test(t)) && !/logo|icon|favicon|לוגו|شعار/i.test(m.fileName ?? ""));
  return {
    productImages: assets.filter((a) => a.type === "PRODUCT_IMAGE").map((a) => a.media),
    businessImages: [...assets.filter((a) => a.type === "BUSINESS_IMAGE").map((a) => a.media), ...library],
    videos: assets.filter((a) => a.type === "VIDEO" || a.media.kind === "VIDEO").map((a) => a.media),
    logo: assets.find((a) => a.type === "LOGO")?.media ?? null,
  };
}

/** Image Creator Agent: AI image when a provider exists; branded card otherwise. */
async function createVisual(b: BrandBrain, item: ContentItem, copy: Pick<PostCopy, "visualPrompt" | "headline" | "textOverlay">, agentRunId?: string): Promise<MediaFile> {
  const aspect = aspectFor(item.type);
  const colors = b.profile?.brandColors?.length ? b.profile.brandColors : [];
  const { images, providerKey } = await generateImages(
    { businessId: b.business.id, agent: "IMAGE_CREATOR", operation: "content.image", agentRunId },
    { prompt: copy.visualPrompt, aspectRatio: aspect, brandColors: colors, style: b.profile?.visualStyle ?? b.profile?.brandStyles.join(", ") ?? undefined, count: 1 },
  );
  if (providerKey === "mock") {
    const png = await renderBrandCard({ headline: copy.headline || copy.textOverlay || b.business.name, businessName: b.business.name, colors, aspectRatio: aspect, rtl: b.locale !== "en" });
    return saveUpload({ businessId: b.business.id, fileName: `ai-visual-${item.id}.png`, declaredMime: "image/png", bytes: png, tags: ["ai", "visual"], source: "GENERATED" });
  }
  return saveGenerated(b.business.id, images[0]!, `ai-visual-${item.id}`, ["visual"]);
}

function pickOwnerImage(media: Awaited<ReturnType<typeof brandMedia>>, item: ContentItem, seed: number): MediaFile | null {
  const pool = item.goal === "PROMOTE_PRODUCT" || item.goal === "OFFER" ? media.productImages : [...media.businessImages, ...media.productImages];
  return pool.length ? pool[seed % pool.length]! : null;
}

async function scoreData(scores: PostCopy["scores"]) {
  return { scoreHook: scores.hook, scoreVisual: scores.visual, scoreCta: scores.cta, scoreBrandMatch: scores.brandMatch, scorePotential: scores.potential };
}

// ───────────── Posts / carousels / stories ─────────────

export async function generatePost(businessId: string, contentItemId: string, agentRunId?: string) {
  return withAgentRun(agentRunId, async (progress) => {
    const item = await prisma.contentItem.findFirstOrThrow({ where: { id: contentItemId, businessId } });
    // Idempotent on job retries: content that already moved on is left alone.
    if (item.status !== "GENERATING" && !canTransition(item.status, "GENERATING")) return { skipped: true as const, status: item.status };
    if (item.status === "IDEA") await assertCanCreate(businessId, item.type === "REEL" ? "REEL" : item.type === "STORY" ? "STORY" : "POST");
    // Nothing is written before the AI knows what the business does and sells.
    if (item.status !== "GENERATING") assertBrandReady(await loadBrandBrain(businessId));
    if (item.status !== "GENERATING") await setStatus(item, "GENERATING", { lastError: null });
    try {
      const b = await loadBrandBrain(businessId);
      const seed = await latestVersion(contentItemId);
      await progress("Writing your caption...");
      const copy = await writePostCopy(b, item, seed, agentRunId);
      await progress("Designing your visual...");
      const media = await brandMedia(businessId);
      const pick = (await prisma.contentItem.count({ where: { businessId } })) + (seed?.number ?? 0);
      const ownerImage = pickOwnerImage(media, item, pick);
      let visual: MediaFile;
      if (copy.needsRealMedia) {
        // The post shows the business's own product/screens/place: only the owner's real media will do. Never fake it.
        const real = [...media.productImages, ...media.businessImages];
        if (!real.length) {
          await askForRealMedia(b, item);
          throw new AppError("VALIDATION", "This post needs the business's real photos or screenshots", { retryable: false, userMessageKey: "errors.NEEDS_OWNER_MEDIA" });
        }
        visual = ownerImage ?? real[pick % real.length]!;
      } else {
        // Prefer the owner's real product photo for product/offer posts; AI visual otherwise.
        visual = ownerImage && (item.goal === "PROMOTE_PRODUCT" || item.goal === "OFFER" || item.goal === "TESTIMONIAL") ? ownerImage : await createVisual(b, item, copy, agentRunId);
      }
      const version = await prisma.contentVersion.create({
        data: {
          contentItemId, number: await nextVersionNumber(contentItemId), hook: copy.hook, headline: copy.headline, caption: copy.caption, cta: copy.cta,
          hashtags: copy.hashtags.map((h) => h.replace(/^#/, "")), textOverlay: copy.textOverlay, visualPrompt: copy.visualPrompt, createdBy: "AI",
          changeSummary: copy.rationale, media: { create: [{ mediaId: visual.id, role: "main", position: 0 }] },
        },
      });
      await prisma.contentItem.update({ where: { id: contentItemId }, data: { currentVersionId: version.id, ...(await scoreData(copy.scores)), title: item.title ?? copy.headline } });
      if (item.type === "POST" || item.type === "CAROUSEL") {
        await prisma.post.upsert({ where: { contentItemId }, create: { contentItemId, isCarousel: item.type === "CAROUSEL", altText: copy.altText }, update: { altText: copy.altText } });
      } else if (item.type === "STORY") {
        await prisma.story.upsert({ where: { contentItemId }, create: { contentItemId }, update: {} });
      }
      await progress("Preparing content for approval...");
      await submitForApproval(contentItemId, { fromStatus: "GENERATING" });
      return { versionId: version.id };
    } catch (err) {
      await markFailed(contentItemId, err);
      throw err;
    }
  }, (r) => r);
}

/** Tell the owner a planned post needs their real photos/screenshots (instead of an AI image that would be fake). */
async function askForRealMedia(b: BrandBrain, item: ContentItem) {
  const topic = item.title ?? item.topic ?? "";
  await notify({
    businessId: b.business.id, type: "SYSTEM", link: "/app/media",
    data: { contentItemId: item.id, kind: "needs_real_media" },
    localizedVars: {
      he: { title: "צריך תמונות אמיתיות שלכם", body: `לפוסט "${topic}" צריך צילומי מסך או תמונות אמיתיות של העסק. העלו אותן לספריית המדיה (תמונות עסק / מוצר), וה-AI ישתמש בהן במקום להמציא.` },
      en: { title: "Your real photos are needed", body: `The post "${topic}" needs real screenshots or photos of your business. Upload them to the media library (business / product images) and the AI will use them instead of making something up.` },
      ar: { title: "محتاجين صور حقيقية إلكم", body: `المنشور "${topic}" محتاج سكرينشوتات أو صور حقيقية من مصلحتكم. نزّلوها بمكتبة الميديا (صور المصلحة / المنتج)، والذكاء الاصطناعي رح يستعملها بدل ما يخترع.` },
    },
  });
}

async function markFailed(contentItemId: string, err: unknown) {
  const msg = err instanceof AppError ? err.userMessageKey : "errors.INTERNAL";
  await prisma.contentItem.updateMany({ where: { id: contentItemId, status: "GENERATING" }, data: { status: "FAILED", lastError: msg } });
}

// ───────────── Reels ─────────────
//
// Pipeline (all in the video queue):
//   reel.generate → script (Claude) → voiceover per scene (ElevenLabs) → each scene gets footage:
//       owner video / owner photo / AI clip (Higgsfield · Gemini Omni, image-to-video from the owner's photo) / AI presenter (HeyGen)
//   reel.render   → polls every AI clip until all are ready
//   reel.compose  → ffmpeg stitches scenes + voiceover + subtitles + logo into one 9:16 Reel → WAITING_APPROVAL
// Without vendor keys (dev / demo) scenes fall back to the owner's photos or branded cards, so the flow always completes.

export const REEL_LENGTHS = [15, 30, 45, 60] as const;
const DEFAULT_REEL_SEC = 30;
const SCENE_MIN = 2;
const SCENE_MAX = 12;

/** Persisted in ContentVersion.script.render so later jobs know what each scene uses. */
interface RenderScene {
  source: "uploaded_video" | "uploaded_image" | "ai_video" | "presenter" | "card";
  durationSec: number;
  mediaId?: string;
  voiceMediaId?: string;
  /** Narration the AI presenter lip-syncs to (kept apart from voiceMediaId, which the composer lays over the clip). */
  presenterAudioMediaId?: string;
  subtitle: string;
  headline: string;
  /** Final brand slide: real logo + CTA. */
  endCard?: boolean;
}

function planDurations(script: ReelScript, targetSec: number): number[] {
  const raw = script.scenes.map((s) => (Number.isFinite(s.durationSec) && s.durationSec > 0 ? s.durationSec : 4));
  const sum = raw.reduce((a, x) => a + x, 0) || 1;
  return raw.map((d) => Math.max(SCENE_MIN, Math.min(SCENE_MAX, Math.round(((d * targetSec) / sum) * 10) / 10)));
}

export async function generateReel(businessId: string, contentItemId: string, agentRunId?: string) {
  return withAgentRun(agentRunId, async (progress) => {
    const item = await prisma.contentItem.findFirstOrThrow({ where: { id: contentItemId, businessId }, include: { reel: true } });
    // Idempotent on job retries: content that already moved on is left alone.
    if (item.status !== "GENERATING" && !canTransition(item.status, "GENERATING")) return { skipped: true as const, status: item.status };
    if (item.status === "IDEA") await assertCanCreate(businessId, "REEL");
    // Nothing is written before the AI knows what the business does and sells.
    if (item.status !== "GENERATING") assertBrandReady(await loadBrandBrain(businessId));
    if (item.status !== "GENERATING") await setStatus(item, "GENERATING", { lastError: null });
    try {
      const b = await loadBrandBrain(businessId);
      const seed = await latestVersion(contentItemId);
      const media = await brandMedia(businessId);
      // Only real media the owner attached; a previous version's AI output (the old Reel, its cover) is never a scene.
      const seedReal = seed?.media.filter((m) => m.media.source !== "GENERATED" && !m.media.deletedAt && !m.media.tags.includes("logo")).map((m) => m.media) ?? [];
      const seedVideos = seedReal.filter((m) => m.kind === "VIDEO");
      const seedImages = seedReal.filter((m) => m.kind === "IMAGE");
      const videos = [...seedVideos, ...media.videos];
      const images = [...seedImages, ...media.productImages, ...media.businessImages];
      const targetSec = item.reel?.durationSec && item.reel.durationSec >= 10 ? Math.min(90, item.reel.durationSec) : DEFAULT_REEL_SEC;
      await progress("Writing your Reel script...");
      const script = await writeReelScript(b, item, seed, { images: images.length, videos: videos.length, targetSec }, agentRunId);
      const version = await prisma.contentVersion.create({
        data: {
          contentItemId, number: await nextVersionNumber(contentItemId), hook: script.hook, caption: script.caption, cta: script.cta,
          hashtags: script.hashtags.map((h) => h.replace(/^#/, "")), headline: script.idea.slice(0, 120), textOverlay: script.scenes.map((s) => s.overlay).join(" | "),
          visualPrompt: script.thumbnailPrompt, createdBy: "AI", changeSummary: script.idea,
          script: { scenes: script.scenes, voiceover: script.voiceoverScript, subtitles: script.subtitles, music: script.musicSuggestion, durationSec: script.durationSec } as Prisma.InputJsonValue,
        },
      });
      await prisma.contentItem.update({ where: { id: contentItemId }, data: { currentVersionId: version.id, ...(await scoreData(script.scores)), title: item.title ?? script.idea.slice(0, 140) } });
      await prisma.reel.upsert({
        where: { contentItemId },
        create: { contentItemId, durationSec: targetSec, musicSuggestion: script.musicSuggestion, hasSubtitles: true, hasPresenter: script.scenes.some((s) => s.source === "presenter"), renderStatus: "RUNNING" },
        update: { musicSuggestion: script.musicSuggestion, renderStatus: "RUNNING" },
      });

      await progress("Recording the voiceover...");
      const plan = await planScenes(b, item, script, targetSec, videos, images, agentRunId);
      await progress("Creating your Reel...");
      return await startReelRender(b, item, version, script, plan, images, agentRunId);
    } catch (err) {
      await markFailed(contentItemId, err);
      await prisma.reel.updateMany({ where: { contentItemId }, data: { renderStatus: "FAILED" } });
      throw err;
    }
  }, (r) => r as Prisma.InputJsonValue);
}

/** Voiceover per scene (sets each scene's real length) + which owner media each scene uses. */
async function planScenes(b: BrandBrain, item: ContentItem, script: ReelScript, targetSec: number, videos: MediaFile[], images: MediaFile[], agentRunId?: string): Promise<RenderScene[]> {
  const durations = planDurations(script, targetSec);
  const voiceOn = await hasRealProvider("VOICE");
  let voiceFailed = false;
  const presenterOn = await hasRealProvider("PRESENTER");
  const speaker = resolveSpeaker(b.business, b.locale);
  let v = 0;
  let im = 0;
  const out: RenderScene[] = [];
  for (const [i, s] of script.scenes.entries()) {
    const scene: RenderScene = { source: s.source, durationSec: durations[i]!, subtitle: s.voiceover, headline: s.overlay };
    if (s.source === "presenter" && !presenterOn) scene.source = "ai_video";
    if (scene.source === "uploaded_video") {
      if (videos.length) scene.mediaId = videos[v++ % videos.length]!.id;
      else scene.source = images.length ? "uploaded_image" : "card";
    }
    // A scene planned around the owner's real media never turns into invented AI footage: no media → a designed card.
    if (scene.source === "uploaded_image") {
      if (images.length) scene.mediaId = images[im++ % images.length]!.id;
      else scene.source = "card";
    }
    // The end card is always the brand slide with the real logo and the CTA.
    if (i === script.scenes.length - 1 && script.scenes.length > 1) {
      scene.source = "card";
      scene.mediaId = undefined;
      scene.endCard = true;
    }
    // Voiceover in the business's voice. Scene stretches to fit the spoken line. Presenter scenes get the same
    // voice as narration for the avatar to lip-sync, so the brand sounds the same with or without a presenter.
    if (voiceOn && s.voiceover.trim()) {
      try {
        const { audio } = await synthesizeVoice({ businessId: b.business.id, agent: "REEL_CREATOR", operation: "reel.voice", agentRunId }, { text: s.voiceover.slice(0, 600), language: b.locale, voiceId: speaker.voiceId, gender: speaker.gender });
        const file = await saveGenerated(b.business.id, audio, `reel-${item.id}-voice-${i}`, ["reel", "voice"]);
        if (scene.source === "presenter") scene.presenterAudioMediaId = file.id;
        else scene.voiceMediaId = file.id;
        const len = await withTempFile(await readMediaBytes(file), ".mp3", (p) => mediaDuration(p));
        if (len) scene.durationSec = Math.min(SCENE_MAX + 3, Math.max(scene.durationSec, Math.round((len + 0.4) * 10) / 10));
      } catch (err) {
        voiceFailed = true;
        log.warn("reel.voice.failed", { contentItemId: item.id, scene: i, error: (err as Error).message });
      }
    }
    out.push(scene);
  }
  // A Reel narrated in some scenes and silent in others sounds broken: if any narration failed (e.g. out of
  // credits), drop the narration everywhere so the Reel stays consistent (music + captions only).
  if (voiceOn && voiceFailed) for (const sc of out) sc.voiceMediaId = undefined;
  return out;
}

async function withTempFile<T>(bytes: Uint8Array, ext: string, fn: (path: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "mm-"));
  try {
    const p = join(dir, `f${ext}`);
    await writeFile(p, bytes);
    return await fn(p);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function startReelRender(b: BrandBrain, item: ContentItem, version: ContentVersion, script: ReelScript, plan: RenderScene[], images: MediaFile[], agentRunId?: string) {
  const businessId = b.business.id;
  const videoOn = await hasRealProvider("VIDEO");
  const tier = (await getEntitlements(businessId)).planKey ?? undefined;
  const jobs: ReelSceneJob[] = [];
  let im = 0;
  for (const [i, scene] of plan.entries()) {
    const ctx = { businessId, agent: "REEL_CREATOR" as const, agentRunId };
    try {
      if (scene.source === "presenter") {
        const narration = scene.presenterAudioMediaId ? await prisma.mediaFile.findFirst({ where: { id: scene.presenterAudioMediaId, businessId } }) : null;
        const audio = narration ? { data: await readMediaBytes(narration), mimeType: narration.mimeType } : undefined;
        const job = await submitPresenter({ ...ctx, operation: "reel.presenter" }, { script: script.scenes[i]!.voiceover || script.voiceoverScript, language: b.locale, aspectRatio: "9:16", audio, avatarId: resolveSpeaker(b.business, b.locale).presenterId });
        jobs.push({ scene: i, kind: "PRESENTER", providerKey: job.providerKey, jobId: job.jobId, charged: { op: "video.presenter", units: 1 } });
        continue;
      }
      if (scene.source !== "ai_video") continue;
      // Start frame: the owner's real photo when there is one, so the AI animates *their* product / place.
      const frame = images.length ? images[im++ % images.length]! : null;
      if (!videoOn) {
        // Demo / dev: no video vendor → the owner's photo (slow push-in) or a branded card.
        if (frame) Object.assign(scene, { source: "uploaded_image", mediaId: frame.id });
        else scene.source = "card";
        continue;
      }
      const seconds = Math.ceil(scene.durationSec);
      const job = await submitVideo(
        { ...ctx, operation: "reel.video", credit: { op: "video.second", units: seconds } },
        {
          mode: frame ? "image-to-video" : "text-to-video",
          prompt: `${script.scenes[i]!.visual}. Vertical 9:16 Instagram Reel shot for ${b.business.name}. Realistic, cinematic lighting, smooth camera motion, no text or logos in frame.`,
          imageUrl: frame ? await mediaUrl(frame, 6 * 3600) : undefined,
          imageData: frame ? { data: await readMediaBytes(frame), mimeType: frame.mimeType } : undefined,
          durationSec: seconds,
          aspectRatio: "9:16",
          tier,
        },
      );
      jobs.push({ scene: i, kind: "VIDEO", providerKey: job.providerKey, jobId: job.jobId, charged: { op: "video.second", units: seconds } });
    } catch (err) {
      // Out of video credits / vendor down → this scene degrades to a still instead of failing the whole Reel.
      log.warn("reel.scene.submit_failed", { contentItemId: item.id, scene: i, error: (err as Error).message });
      const frame = images.length ? images[i % images.length]! : null;
      if (frame) Object.assign(scene, { source: "uploaded_image", mediaId: frame.id });
      else scene.source = "card";
    }
  }
  await prisma.contentVersion.update({ where: { id: version.id }, data: { script: { ...(version.script as Prisma.JsonObject), render: plan as unknown as Prisma.InputJsonValue } } });
  await prisma.reel.update({
    where: { contentItemId: item.id },
    data: { durationSec: Math.round(plan.reduce((a, s) => a + s.durationSec, 0)), hasVoiceover: plan.some((s) => s.voiceMediaId), hasPresenter: plan.some((s) => s.source === "presenter"), renderJobId: jobs.map((j) => j.jobId).join(",").slice(0, 500) || null },
  });
  if (jobs.length) {
    await dispatch("reel.render", { businessId, contentItemId: item.id, versionId: version.id, startedAt: Date.now(), jobs }, { delayMs: 8000 });
    return { versionId: version.id, mode: "rendering", clips: jobs.length };
  }
  await dispatch("reel.compose", { businessId, contentItemId: item.id, versionId: version.id, clips: {} });
  return { versionId: version.id, mode: "composing" };
}

const RENDER_TIMEOUT_MS = 30 * 60_000;

/** reel.render job: polls each unfinished clip once; re-enqueues itself until every clip is ready (or failed). */
export async function pollReelRender(p: JobPayloads["reel.render"]) {
  const jobs = p.jobs.map((j) => ({ ...j }));
  for (const j of jobs) {
    if (j.mediaId || j.error) continue;
    try {
      const status = j.kind === "PRESENTER" ? await pollPresenter(j.providerKey, j.jobId) : await pollVideo(j.providerKey, j.jobId);
      if (status.state === "succeeded" && status.result) {
        j.mediaId = (await saveGenerated(p.businessId, status.result, `reel-${p.contentItemId}-scene-${j.scene}`, ["reel", "clip"])).id;
      } else if (status.state === "failed") {
        j.error = (status.error ?? "failed").slice(0, 300);
        log.warn("reel.clip.failed", { contentItemId: p.contentItemId, scene: j.scene, error: j.error });
        await refundClip(p.businessId, j);
      }
    } catch (err) {
      log.warn("reel.clip.poll_error", { contentItemId: p.contentItemId, scene: j.scene, error: (err as Error).message });
    }
  }
  const waiting = jobs.filter((j) => !j.mediaId && !j.error);
  if (waiting.length) {
    if (Date.now() - p.startedAt > RENDER_TIMEOUT_MS) {
      for (const j of waiting) {
        j.error = "timeout";
        await refundClip(p.businessId, j);
      }
    } else {
      await dispatch("reel.render", { ...p, jobs }, { delayMs: 10_000 });
      return { state: "running", ready: jobs.length - waiting.length, total: jobs.length };
    }
  }
  if (!jobs.some((j) => j.mediaId) && !(await renderPlan(p.versionId)).some((s) => s.mediaId)) {
    // Every scene depended on the vendor and all of them failed — nothing worth composing.
    throw new AppError("VIDEO_GENERATION_FAILED", jobs[0]?.error ?? "Video provider failed", { retryable: false });
  }
  const clips = Object.fromEntries(jobs.filter((j) => j.mediaId).map((j) => [String(j.scene), j.mediaId!]));
  await dispatch("reel.compose", { businessId: p.businessId, contentItemId: p.contentItemId, versionId: p.versionId, clips });
  return { state: "composing" };
}

async function refundClip(businessId: string, j: ReelSceneJob) {
  if (!j.charged) return;
  await refundCredits(businessId, creditCost(j.charged.op, j.charged.units), `Failed: reel clip ${j.scene}`);
  j.charged = undefined;
}

async function renderPlan(versionId: string): Promise<RenderScene[]> {
  const v = await prisma.contentVersion.findUniqueOrThrow({ where: { id: versionId }, select: { script: true } });
  return ((v.script as { render?: RenderScene[] } | null)?.render ?? []) as RenderScene[];
}

/** reel.compose job: downloads every scene's media and renders the final Reel with ffmpeg. */
export async function composeReelJob(p: JobPayloads["reel.compose"]) {
  const reel = await prisma.reel.findUnique({ where: { contentItemId: p.contentItemId } });
  if (reel?.renderStatus === "SUCCEEDED") return { skipped: true };
  const plan = await renderPlan(p.versionId);
  const b = await loadBrandBrain(p.businessId);
  const owned = async (id?: string) => (id ? prisma.mediaFile.findFirst({ where: { id, businessId: p.businessId, deletedAt: null } }) : null);
  const workDir = await mkdtemp(join(tmpdir(), "reel-"));
  try {
    const logoMedia = (await brandMedia(p.businessId)).logo;
    let logoPng: Uint8Array | undefined;
    if (logoMedia) {
      try {
        logoPng = await toPng(await readMediaBytes(logoMedia), 340);
      } catch {
        logoPng = undefined;
      }
    }
    const site = b.business.website ? b.business.website.replace(/^https?:\/\//, "").replace(/\/$/, "") : undefined;
    const scenes: ComposeScene[] = [];
    for (const [i, s] of plan.entries()) {
      const clip = await owned(p.clips[String(i)]);
      const media = clip ?? (await owned(s.mediaId));
      let kind: ComposeScene["kind"] = "image";
      let path = join(workDir, `scene-${i}.png`);
      let loaded = false;
      if (media) {
        try {
          const bytes = await readMediaBytes(media);
          if (media.kind === "VIDEO") {
            kind = "video";
            path = join(workDir, `scene-${i}.mp4`);
            await writeFile(path, bytes);
          } else await writeFile(path, await toPng(bytes));
          loaded = true;
        } catch (err) {
          log.warn("reel.compose.media_unavailable", { scene: i, error: (err as Error).message });
        }
      }
      if (!loaded) {
        const colors = b.profile?.brandColors?.length ? b.profile.brandColors : [];
        await writeFile(path, await renderBrandCard({
          headline: s.endCard ? b.business.name : s.headline || b.business.name,
          cta: s.endCard ? s.headline || undefined : undefined,
          sub: s.endCard ? site : undefined,
          logo: s.endCard ? logoPng : undefined,
          businessName: b.business.name, colors, aspectRatio: "9:16", rtl: b.locale !== "en",
        }));
      }
      let voicePath: string | undefined;
      const voice = await owned(s.voiceMediaId);
      if (voice) {
        try {
          voicePath = join(workDir, `voice-${i}.mp3`);
          await writeFile(voicePath, await readMediaBytes(voice));
        } catch {
          voicePath = undefined;
        }
      }
      // A card already shows the headline big → only the subtitle goes on top.
      scenes.push({ kind, path, durationSec: s.durationSec, clipAudio: s.source === "presenter" && !!clip, subtitle: s.subtitle, headline: loaded ? s.headline : undefined, voicePath });
    }
    let logoPath: string | undefined;
    if (logoPng) {
      logoPath = join(workDir, "logo.png");
      await writeFile(logoPath, logoPng);
    }
    const outPath = join(workDir, "reel.mp4");
    let video: MediaFile;
    let cover: MediaFile | null = null;
    try {
      const { durationSec } = await composeReel({ scenes, workDir, outPath, logoPath, rtl: b.locale !== "en", accent: b.profile?.brandColors?.[0] });
      video = await saveUpload({ businessId: p.businessId, fileName: `reel-${p.contentItemId}.mp4`, declaredMime: "video/mp4", bytes: await readFile(outPath), tags: ["ai", "reel"], source: "GENERATED" });
      await prisma.mediaFile.update({ where: { id: video.id }, data: { width: 1080, height: 1920, durationSec } });
      const coverPath = join(workDir, "cover.jpg");
      await extractCover(outPath, coverPath, Math.min(1.5, durationSec / 2));
      cover = await saveUpload({ businessId: p.businessId, fileName: `reel-${p.contentItemId}-cover.jpg`, declaredMime: "image/jpeg", bytes: await readFile(coverPath), tags: ["ai", "reel", "cover"], source: "GENERATED" });
      await prisma.reel.update({ where: { contentItemId: p.contentItemId }, data: { durationSec: Math.round(durationSec) } });
    } catch (err) {
      // Worker without ffmpeg: ship the first rendered clip rather than nothing (logged loudly for ops).
      const first = Object.values(p.clips)[0];
      const fallback = err instanceof AppError && err.details?.ffmpegMissing && first ? await owned(first) : null;
      if (!fallback) throw err;
      log.error("reel.compose.ffmpeg_missing_fallback", { contentItemId: p.contentItemId });
      video = fallback;
    }
    await finishReel(p.businessId, p.contentItemId, p.versionId, video, cover);
    return { state: "succeeded", mediaId: video.id };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

async function finishReel(businessId: string, contentItemId: string, versionId: string, video: MediaFile, cover: MediaFile | null) {
  await prisma.contentMedia.deleteMany({ where: { versionId } });
  await prisma.contentMedia.createMany({
    data: [{ versionId, mediaId: video.id, role: "main", position: 0 }, ...(cover ? [{ versionId, mediaId: cover.id, role: "cover", position: 1 }] : [])],
  });
  await prisma.reel.update({ where: { contentItemId }, data: { renderStatus: "SUCCEEDED" } });
  await submitForApproval(contentItemId, { fromStatus: "GENERATING" });
  log.info("reel.ready", { businessId, contentItemId });
}

export async function onReelRenderFailed(contentItemId: string, err: AppError) {
  await prisma.reel.updateMany({ where: { contentItemId }, data: { renderStatus: "FAILED" } });
  await prisma.contentItem.updateMany({ where: { id: contentItemId, status: "GENERATING" }, data: { status: "FAILED", lastError: err.userMessageKey } });
}

// ───────────── Revisions (change requests, quick tweaks) ─────────────

export async function reviseItem(p: { businessId: string; contentItemId: string; approvalId?: string; request: string; userId?: string; regenerateVisual?: boolean }) {
  const item = await prisma.contentItem.findFirstOrThrow({ where: { id: p.contentItemId, businessId: p.businessId } });
  const current = await latestVersion(p.contentItemId);
  if (!current) throw new AppError("NOT_FOUND", "Nothing to revise yet");
  await setStatus(item, "GENERATING", { lastError: null });
  try {
    const b = await loadBrandBrain(p.businessId);
    const rev = await reviseContent(b, item, current, p.request);
    const regenerate = p.regenerateVisual || rev.regenerateVisual;
    let mediaLinks = current.media.map((m) => ({ mediaId: m.mediaId, role: m.role, position: m.position }));
    if (regenerate && item.type !== "REEL") {
      const visual = await createVisual(b, item, { visualPrompt: rev.visualPrompt, headline: rev.headline, textOverlay: rev.textOverlay });
      mediaLinks = [{ mediaId: visual.id, role: "main", position: 0 }];
    }
    const version = await prisma.contentVersion.create({
      data: {
        contentItemId: item.id, number: current.number + 1, hook: rev.hook, headline: rev.headline, caption: rev.caption, cta: rev.cta,
        hashtags: rev.hashtags.map((h) => h.replace(/^#/, "")), textOverlay: rev.textOverlay, visualPrompt: rev.visualPrompt,
        script: current.script ?? undefined, changeRequest: p.request, changeSummary: rev.changeSummary, createdBy: "AI",
        media: { create: mediaLinks },
      },
    });
    await prisma.contentItem.update({
      where: { id: item.id },
      data: { currentVersionId: version.id, scoreHook: rev.scores.hook, scoreVisual: rev.scores.visual, scoreCta: rev.scores.cta, scoreBrandMatch: rev.scores.brandMatch, scorePotential: rev.scores.potential },
    });
    if (p.approvalId) {
      await prisma.approvalMessage.create({ data: { approvalId: p.approvalId, author: "AI", body: rev.replyToOwner, meta: { versionId: version.id, changeSummary: rev.changeSummary } } });
    }
    await submitForApproval(item.id, { fromStatus: "GENERATING", previousApprovalId: p.approvalId });
    return { versionId: version.id };
  } catch (err) {
    await markFailed(item.id, err);
    throw err;
  }
}

export { log as productionLog };
