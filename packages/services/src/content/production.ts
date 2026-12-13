import { AppError, assertTransition, canTransition, createLogger, type ContentStatus } from "@marketmind/core";
import { prisma, type ContentItem, type ContentVersion, type MediaFile, type Prisma } from "@marketmind/db";
import { generateImages, pollPresenter, pollVideo, submitPresenter, submitVideo } from "../ai/runtime";
import { loadBrandBrain, type BrandBrain } from "../agents/brand";
import { aspectFor, reviseContent, writePostCopy, writeReelScript, type PostCopy, type ReelScript } from "../agents/creative";
import { withAgentRun } from "../agents/run";
import { assertCanCreate } from "../entitlements";
import { dispatch } from "../jobs/dispatch";
import { renderBrandCard, saveGenerated, saveUpload } from "../media";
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
  return {
    productImages: assets.filter((a) => a.type === "PRODUCT_IMAGE").map((a) => a.media),
    businessImages: assets.filter((a) => a.type === "BUSINESS_IMAGE").map((a) => a.media),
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
    if (item.status !== "GENERATING") await setStatus(item, "GENERATING", { lastError: null });
    try {
      const b = await loadBrandBrain(businessId);
      const seed = await latestVersion(contentItemId);
      await progress("Writing your caption...");
      const copy = await writePostCopy(b, item, seed, agentRunId);
      await progress("Designing your visual...");
      const media = await brandMedia(businessId);
      const ownerImage = pickOwnerImage(media, item, (await prisma.contentItem.count({ where: { businessId } })) + (seed?.number ?? 0));
      // Prefer the owner's real product photo for product/offer posts; AI visual otherwise.
      const visual = ownerImage && (item.goal === "PROMOTE_PRODUCT" || item.goal === "OFFER" || item.goal === "TESTIMONIAL") ? ownerImage : await createVisual(b, item, copy, agentRunId);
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

async function markFailed(contentItemId: string, err: unknown) {
  const msg = err instanceof AppError ? err.userMessageKey : "errors.INTERNAL";
  await prisma.contentItem.updateMany({ where: { id: contentItemId, status: "GENERATING" }, data: { status: "FAILED", lastError: msg } });
}

// ───────────── Reels ─────────────

export async function generateReel(businessId: string, contentItemId: string, agentRunId?: string) {
  return withAgentRun(agentRunId, async (progress) => {
    const item = await prisma.contentItem.findFirstOrThrow({ where: { id: contentItemId, businessId } });
    // Idempotent on job retries: content that already moved on is left alone.
    if (item.status !== "GENERATING" && !canTransition(item.status, "GENERATING")) return { skipped: true as const, status: item.status };
    if (item.status === "IDEA") await assertCanCreate(businessId, "REEL");
    if (item.status !== "GENERATING") await setStatus(item, "GENERATING", { lastError: null });
    try {
      const b = await loadBrandBrain(businessId);
      const seed = await latestVersion(contentItemId);
      const media = await brandMedia(businessId);
      const seedVideos = seed?.media.filter((m) => m.media.kind === "VIDEO").map((m) => m.media) ?? [];
      const seedImages = seed?.media.filter((m) => m.media.kind === "IMAGE").map((m) => m.media) ?? [];
      const videos = [...seedVideos, ...media.videos];
      const images = [...seedImages, ...media.productImages, ...media.businessImages];
      await progress("Writing your Reel script...");
      const script = await writeReelScript(b, item, seed, { images: images.length, videos: videos.length }, agentRunId);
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
        create: { contentItemId, durationSec: script.durationSec, musicSuggestion: script.musicSuggestion, hasVoiceover: true, hasSubtitles: true, hasPresenter: script.scenes.some((s) => s.source === "presenter"), renderStatus: "RUNNING" },
        update: { durationSec: script.durationSec, musicSuggestion: script.musicSuggestion, renderStatus: "RUNNING" },
      });

      await progress("Creating your Reel...");
      return await startReelRender(b, item, version, script, videos, images, agentRunId);
    } catch (err) {
      await markFailed(contentItemId, err);
      await prisma.reel.updateMany({ where: { contentItemId }, data: { renderStatus: "FAILED" } });
      throw err;
    }
  }, (r) => r as Prisma.InputJsonValue);
}

async function startReelRender(b: BrandBrain, item: ContentItem, version: ContentVersion, script: ReelScript, videos: MediaFile[], images: MediaFile[], agentRunId?: string) {
  // Uploaded footage covers the Reel → assemble right away (composition provider), no paid generation needed.
  const needsPresenter = script.scenes.some((s) => s.source === "presenter");
  const needsAiVideo = script.scenes.some((s) => s.source === "ai_video") || videos.length === 0;
  if (!needsAiVideo && !needsPresenter) {
    await finishReel(b.business.id, item.id, version.id, videos[0]!, images[0] ?? null);
    return { versionId: version.id, mode: "uploaded" };
  }
  const aiSeconds = Math.min(30, Math.max(5, script.scenes.filter((s) => s.source === "ai_video").reduce((a, s) => a + s.durationSec, 0) || script.durationSec));
  const job = needsPresenter
    ? await submitPresenter({ businessId: b.business.id, agent: "REEL_CREATOR", operation: "reel.presenter", agentRunId }, { script: script.voiceoverScript, language: b.locale, aspectRatio: "9:16" })
    : await submitVideo(
        { businessId: b.business.id, agent: "REEL_CREATOR", operation: "reel.video", agentRunId },
        { mode: images.length ? "image-to-video" : "text-to-video", prompt: `${script.idea}. ${script.scenes.map((s) => s.visual).join(". ")}`, imageUrl: undefined, durationSec: aiSeconds, aspectRatio: "9:16" },
      );
  await prisma.reel.update({ where: { contentItemId: item.id }, data: { renderJobId: job.jobId } });
  await dispatch(
    "reel.render",
    { businessId: b.business.id, contentItemId: item.id, versionId: version.id, providerKey: job.providerKey, providerJobId: job.jobId, kind: needsPresenter ? "PRESENTER" : "VIDEO", startedAt: Date.now() },
    { delayMs: 4000 },
  );
  return { versionId: version.id, mode: "rendering" };
}

const RENDER_TIMEOUT_MS = 25 * 60_000;

/** reel.render job: polls the provider once; re-enqueues itself while the render is still running. */
export async function pollReelRender(p: { businessId: string; contentItemId: string; versionId: string; providerKey: string; providerJobId: string; kind: "VIDEO" | "PRESENTER"; startedAt: number }) {
  const status = p.kind === "PRESENTER" ? await pollPresenter(p.providerKey, p.providerJobId) : await pollVideo(p.providerKey, p.providerJobId);
  if (status.state === "pending" || status.state === "running") {
    if (Date.now() - p.startedAt > RENDER_TIMEOUT_MS) throw new AppError("VIDEO_GENERATION_FAILED", "Video render timed out", { retryable: false });
    await dispatch("reel.render", p, { delayMs: 10_000 });
    return { state: status.state };
  }
  if (status.state === "failed" || !status.result) throw new AppError("VIDEO_GENERATION_FAILED", status.error ?? "Video provider failed", { retryable: false });
  const file = await saveGenerated(p.businessId, status.result, `reel-${p.contentItemId}`, ["reel"]);
  const images = (await brandMedia(p.businessId)).productImages;
  await finishReel(p.businessId, p.contentItemId, p.versionId, file, images[0] ?? null);
  return { state: "succeeded" };
}

/**
 * Composition step: stitches clips + subtitles + logo + music into the final vertical video.
 * Delegated to a composition provider in production (e.g. Shotstack / Creatomate / an ffmpeg worker);
 * the first clip is used as the deliverable until one is connected.
 */
async function finishReel(businessId: string, contentItemId: string, versionId: string, video: MediaFile, cover: MediaFile | null) {
  await prisma.contentMedia.createMany({
    data: [{ versionId, mediaId: video.id, role: "main", position: 0 }, ...(cover ? [{ versionId, mediaId: cover.id, role: "cover", position: 1 }] : [])],
  });
  await prisma.reel.update({ where: { contentItemId }, data: { renderStatus: "SUCCEEDED" } });
  await submitForApproval(contentItemId, { fromStatus: "GENERATING" });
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
