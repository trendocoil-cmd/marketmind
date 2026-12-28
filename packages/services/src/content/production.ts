import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { z } from "zod";
import { join } from "node:path";
import { AppError, assertTransition, canTransition, createLogger, resolveSpeaker, voicesFor, type ContentStatus, type JobPayloads, type ReelSceneJob } from "@marketmind/core";
import { prisma, type ContentItem, type ContentVersion, type MediaFile, type Prisma } from "@marketmind/db";
import { editImage, generateAudioAsset, generateImages, generateJson, hasRealProvider, pollPresenter, pollVideo, submitPresenter, submitVideo, synthesizeVoice } from "../ai/runtime";
import { assertBrandReady, loadBrandBrain, spokenDialect, type BrandBrain } from "../agents/brand";
import { gridLook } from "../agents/playbooks";
import { aspectFor, reviseContent, reviseReelScript, writeCarouselPlan, writePostCopy, writeReelScript, type CarouselPlan, type PostCopy, type ReelScript } from "../agents/creative";
import { withAgentRun } from "../agents/run";
import { assertCanCreate, creditCost, getCreditBalances, getEntitlements, refundCredits } from "../entitlements";
import { dispatch } from "../jobs/dispatch";
import { brandSurface, mediaUrl, readMediaBytes, renderBrandCard, saveGenerated, saveUpload } from "../media";
import { canFilmScreens, openMotionStudio, type MotionStudio } from "./motion";
import { composeReel, cutAudio, focusDevice, renderPhotoPost, renderProductPost, speedAudio, speedVideo, extractCover, mediaDuration, renderScreenScene, silences, synthWhoosh, toPng, type ComposeScene } from "./compose";
import { notify } from "../notifications";
import { choosePhotos, isPastPost, isReference, PAST_POST, postable, type PhotoChoice } from "./photo-choice";
import { brandLook, brandTemplates, describeMedia, isTemplate, mediaView } from "./media-insight";
import { hasDigits, westernDigits } from "./digits";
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
    where: { businessId, type: { in: ["PRODUCT_IMAGE", "BUSINESS_IMAGE", "VIDEO", "LOGO", "PREVIOUS_POST"] }, media: { deletedAt: null } },
    include: { media: true },
    orderBy: { createdAt: "desc" },
  });
  // Photos the owner uploaded straight to the media library (not filed as a brand asset) are real business photos too.
  // Logos and app icons are not photos: never use them as a post visual or a Reel scene.
  const biz = await prisma.business.findUnique({ where: { id: businessId }, select: { logoMediaId: true } });
  const filed = new Set([...assets.map((a) => a.mediaId), ...(biz?.logoMediaId ? [biz.logoMediaId] : [])]);
  const library = (await prisma.mediaFile.findMany({ where: { businessId, kind: "IMAGE", source: "UPLOADED", deletedAt: null }, orderBy: { createdAt: "desc" }, take: 40 }))
    .filter((m) => !filed.has(m.id) && !m.tags.some((t) => /logo|icon/i.test(t)) && !/logo|icon|favicon|לוגו|شعار/i.test(m.fileName ?? ""));
  // The owner's design templates are backgrounds to build on, never content to show.
  return {
    productImages: assets.filter((a) => a.type === "PRODUCT_IMAGE" && !isTemplate(a.media)).map((a) => a.media),
    businessImages: [...assets.filter((a) => a.type === "BUSINESS_IMAGE" && !isTemplate(a.media)).map((a) => a.media), ...library.filter((m) => !isTemplate(m))],
    // Their own old ads and posts: not photos, so never a scene or a slide (they used to slip in through the library).
    pastPosts: assets.filter((a) => a.type === "PREVIOUS_POST" && a.media.kind === "IMAGE" && !isTemplate(a.media)).map((a) => a.media),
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

/** A post about the business's own product: their real screenshot designed in its device on their ad backdrop (local, no AI image). */
async function designProductPost(b: BrandBrain, item: ContentItem, media: MediaFile, headline: string): Promise<MediaFile> {
  const aspect = aspectFor(item.type);
  const height = aspect === "4:5" ? 1350 : aspect === "9:16" ? 1920 : 1080;
  const png = await renderProductPost({
    image: await readMediaBytes(media),
    view: (mediaView(media) as "mobile_screen" | "desktop_screen" | "mockup" | undefined) ?? "mockup",
    headline: headline || b.business.name,
    ...brandSurface(b.profile?.brandColors ?? []),
    rtl: b.locale !== "en",
    look: await brandLook(b.business.id).catch(() => null),
    height,
    background: await templateBytes((await brandTemplates(b.business.id, aspect === "9:16" ? "9:16" : aspect === "4:5" ? "4:5" : "1:1")).plain),
  });
  return saveUpload({ businessId: b.business.id, fileName: `post-${item.id}.png`, declaredMime: "image/png", bytes: new Uint8Array(png), tags: ["ai", "visual", "designed"], source: "GENERATED" });
}

/**
 * The owner's real photo as a feed tile in the business's one look (its Creative Playbook: grade + frame), so the
 * profile grid reads as one designed brand. The original upload is never changed; a styled copy is saved.
 */
async function stylePhotoPost(b: BrandBrain, item: ContentItem, media: MediaFile, headline: string, builtFrom: MediaFile[] = [media]): Promise<MediaFile> {
  try {
    const look = gridLook(b.business, b.profile?.creativePlaybook);
    const aspect = aspectFor(item.type);
    const height = aspect === "4:5" ? 1350 : aspect === "9:16" ? 1920 : 1080;
    const logoId = b.business.logoMediaId;
    const logoFile = look.frame !== "clean" && logoId ? await prisma.mediaFile.findFirst({ where: { id: logoId, businessId: b.business.id, deletedAt: null } }) : null;
    const png = await renderPhotoPost({
      image: await readMediaBytes(media), height, grade: look.treatment, frame: look.frame,
      headline: (headline || "").split(/\s+/).slice(0, look.maxOverlayWords + 2).join(" "),
      accent: brandSurface(b.profile?.brandColors ?? []).accent, rtl: b.locale !== "en",
      logo: logoFile ? await readMediaBytes(logoFile).catch(() => null) : null,
    });
    return await saveUpload({ businessId: b.business.id, fileName: `photo-${item.id}.png`, declaredMime: "image/png", bytes: new Uint8Array(png), tags: ["ai", "visual", "designed", "photo-styled", ...builtFrom.map((m, i) => `${i ? "ref" : "from"}:${m.id}`)], source: "GENERATED" });
  } catch (err) {
    log.warn("photo.style_failed", { itemId: item.id, reason: (err as Error).message.slice(0, 160) });
    return media;
  }
}

type MediaLink = { mediaId: string; role: string; position: number };

/**
 * A real carousel: the designer plans 3-7 slides (cover, one idea each), each rendered locally on the brand's own
 * backdrop (the owner's real screenshot in its device, or a clean text slide), plus the logo + CTA end slide.
 * No AI image is made, so a carousel costs only its text.
 */
async function designCarousel(b: BrandBrain, item: ContentItem, copy: Pick<PostCopy, "hook" | "headline" | "caption" | "cta" | "textOverlay">, seed: Awaited<ReturnType<typeof latestVersion>>, agentRunId?: string, extraInstruction?: string): Promise<{ links: MediaLink[]; plan: CarouselPlan }> {
  const { images, catalog } = await reelPool(b.business.id, seed, agentRunId, item.id);
  const plan = await writeCarouselPlan(b, item, copy, catalog, agentRunId, extraInstruction);
  const colors = b.profile?.brandColors ?? [];
  const rtl = b.locale !== "en";
  const look = await brandLook(b.business.id).catch(() => null);
  // The owner's own templates are the slides' pages: with their logo for text slides, clean for screens and the end slide.
  const tpl = await brandTemplates(b.business.id, "4:5");
  const plainBg = await templateBytes(tpl.plain);
  const logoBg = (await templateBytes(tpl.logo)) ?? plainBg;
  const used = new Set<string>();
  const pngs: Uint8Array[] = [];
  for (const s of plan.slides.slice(0, 8)) {
    const m = images[Number(/^img(\d+)$/.exec(s.mediaRef.trim())?.[1]) - 1];
    if (m && !used.has(m.id) && !isReference(m)) {
      used.add(m.id);
      const view = (isScreen(m) ? mediaView(m) : "mockup") as "mobile_screen" | "desktop_screen" | "mockup";
      // A designed slide of the owner's is cut down to its phone; raw screenshots go in as they are.
      const image = view === "mockup" ? await focusDevice(await readMediaBytes(m)) : await readMediaBytes(m);
      pngs.push(new Uint8Array(await renderProductPost({ image, view, headline: s.headline, ...brandSurface(colors), rtl, look, height: 1350, background: plainBg })));
    } else {
      pngs.push(await renderBrandCard({ headline: s.headline, body: s.body, businessName: b.business.name, colors, aspectRatio: "4:5", rtl, backgroundImage: logoBg }));
    }
  }
  const logoMedia = (await brandMedia(b.business.id)).logo;
  const logo = logoMedia ? await toPng(await readMediaBytes(logoMedia), 340).catch(() => undefined) : undefined;
  const site = b.business.website ? b.business.website.replace(/^https?:\/\//, "").replace(/\/$/, "") : undefined;
  pngs.push(await renderBrandCard({ headline: plan.closingLine || copy.headline || b.business.name, cta: copy.cta, logo, sub: site, businessName: b.business.name, colors, aspectRatio: "4:5", rtl, background: "#ffffff", backgroundImage: plainBg }));
  const links: MediaLink[] = [];
  for (const [i, png] of pngs.entries()) {
    const f = await saveUpload({ businessId: b.business.id, fileName: `carousel-${item.id}-${i + 1}.png`, declaredMime: "image/png", bytes: png, tags: ["ai", "visual", "designed", "slide"], source: "GENERATED" });
    links.push({ mediaId: f.id, role: i === 0 ? "main" : "slide", position: i });
  }
  return { links, plan };
}

async function templateBytes(m: MediaFile | null): Promise<Uint8Array | undefined> {
  return m ? readMediaBytes(m).catch(() => undefined) : undefined;
}

/** Owner screenshots/mockups (not photos) are designed into a post; photos are posted as they are. */
const isScreen = (m: MediaFile) => ["mobile_screen", "desktop_screen", "mockup"].includes(mediaView(m) ?? "");

/** How many other posts show each of the owner's photos (directly, or as the photo a designed picture was built on). */
async function photoUsage(businessId: string, exceptItemId: string): Promise<Map<string, number>> {
  const rows = await prisma.contentMedia.findMany({
    where: { version: { contentItem: { businessId, id: { not: exceptItemId }, type: { not: "REEL" }, status: { notIn: ["REJECTED", "ARCHIVED", "FAILED"] } } } },
    select: { mediaId: true, media: { select: { tags: true } }, version: { select: { id: true, contentItem: { select: { currentVersionId: true } } } } },
  });
  const used = new Map<string, number>();
  const add = (id: string) => used.set(id, (used.get(id) ?? 0) + 1);
  for (const r of rows) {
    if (r.version.id !== r.version.contentItem.currentVersionId) continue;
    add(r.mediaId);
    for (const t of r.media.tags) if (t.startsWith("from:")) add(t.slice(5));
  }
  // Posts being made right now in this worker: their picture is not saved yet, but the photo is taken.
  for (const [itemId, c] of claims) {
    if (Date.now() - c.at > 15 * 60_000) claims.delete(itemId);
    else if (itemId !== exceptItemId && c.businessId === businessId) add(c.mediaId);
  }
  return used;
}
const claims = new Map<string, { businessId: string; mediaId: string; at: number }>();

const VisualReviewSchema = z.object({ ok: z.boolean(), problem: z.string().describe("empty when ok; otherwise the visible mistake in a few words") });

/** A designer's last look before the owner sees the picture. Best effort: when the check itself fails, it passes. */
async function reviewVisual(b: BrandBrain, picture: Uint8Array, hero: Uint8Array, topic: string, agentRunId?: string) {
  const { data } = await generateJson(
    { businessId: b.business.id, agent: "IMAGE_CREATOR", operation: "content.imageReview", agentRunId },
    {
      system: "You are a strict art director checking a picture before it goes on a business's Instagram.",
      prompt: `Image 1 is the finished picture for a post by ${b.business.name} (${b.business.industry ?? "local business"}) about: "${topic}". Image 2 is the business's real photo it was built from.
Reject (ok=false) only for something a customer would notice: empty or half-empty shelves, counters or displays; a picture that has nothing to do with the topic; the product turned into a different product than in image 2; garbled or invented text or logos; deformed hands, faces or objects; food that looks spoiled or artificial.`,
      schema: VisualReviewSchema, schemaName: "visual_review", images: await Promise.all([picture, hero].map(shrink)), effort: "low", maxTokens: 800,
    },
    () => ({ ok: true, problem: "" }),
  ).catch(() => ({ data: { ok: true, problem: "" } }));
  return data;
}

async function shrink(bytes: Uint8Array): Promise<{ data: Uint8Array; mimeType: string }> {
  const jpg = await sharp(Buffer.from(bytes), { limitInputPixels: 80_000_000 }).rotate().resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  return { data: new Uint8Array(jpg), mimeType: "image/jpeg" };
}

/**
 * The post's picture, designed from the owner's own photos: the chosen photo is the subject, the others show the
 * place, and the result is a new finished picture (never the raw upload again). It is checked once and re-made once
 * at our expense. When no designed picture can be made, a real photo that is good enough to publish is used instead.
 */
async function designFromPhotos(b: BrandBrain, item: ContentItem, choice: PhotoChoice<MediaFile>, copy: Pick<PostCopy, "visualPrompt" | "headline" | "textOverlay">, opts: { request?: string; agentRunId?: string } = {}): Promise<MediaFile> {
  const { hero, support, spare } = choice;
  const headline = copy.headline || copy.textOverlay;
  claims.set(item.id, { businessId: b.business.id, mediaId: hero.id, at: Date.now() });
  if (isScreen(hero) && !isPastPost(hero)) return designProductPost(b, item, hero, headline);
  let paid = false;
  try {
    const heroBytes = await readMediaBytes(hero);
    const references = await Promise.all([heroBytes, ...(await Promise.all(support.map((m) => readMediaBytes(m))))].map(shrink));
    const topic = item.topic ?? item.title ?? headline;
    const make = async (fix?: string) => {
      const { images, providerKey } = await generateImages(
        { businessId: b.business.id, agent: "IMAGE_CREATOR", operation: "content.image", agentRunId: opts.agentRunId, credit: { op: "image.generate", units: fix ? 0 : 1 } },
        {
          prompt: `Create a new, finished advertising photograph for an Instagram post about: "${topic}".
Art direction: ${copy.visualPrompt}
${opts.request ? `The owner asked for this change: "${opts.request}".\n` : ""}Photo 1 is the business's real photo (${hero.altText ?? "their product"}) and its product is the subject: keep the product itself true (same kind, cut, shape, colour, texture), and give it a new composition, angle, light and setting; do not copy the framing or the background of the photo.${isPastPost(hero) ? " Photo 1 is an old ad of theirs: take only the product from it, without its text, logo, packaging or layout." : ""}
${support.map((m, i) => `Photo ${i + 2} is another real photo of theirs (${m.altText ?? "their place"})${isReference(m) ? ": use it only to know what the place looks like, never repeat it" : ": use what helps the subject"}.`).join("\n")}
Any shelf, counter or display in the picture is full and tidy, never empty. If a sign or a label would be visible, leave it out of the frame or out of focus. Photorealistic, natural colours, appetising where it is food, clean background, room to breathe near the top corners.${fix ? `\nA previous attempt was rejected for: ${fix}. Avoid it.` : ""}`,
          aspectRatio: aspectFor(item.type), style: b.profile?.visualStyle ?? undefined, references, count: 1,
        },
      );
      // Demo mode has no real designer: the owner's photo is shown instead of a placeholder.
      if (providerKey === "mock") throw new AppError("AI_NO_PROVIDER", "No image provider");
      paid = true;
      const file = await saveGenerated(b.business.id, images[0]!, `ai-visual-${item.id}`, ["visual"]);
      return { file, review: await reviewVisual(b, await readMediaBytes(file), heroBytes, topic, opts.agentRunId) };
    };
    let made = await make();
    if (!made.review.ok) {
      log.warn("visual.rejected", { itemId: item.id, problem: made.review.problem });
      made = await make(made.review.problem);
      if (!made.review.ok && spare) throw new AppError("AI_PROVIDER_ERROR", `Picture failed review: ${made.review.problem}`);
    }
    return await stylePhotoPost(b, item, made.file, headline, [hero, ...support]);
  } catch (err) {
    if (paid) await refundCredits(b.business.id, creditCost("image.generate", 1), "Failed: content.image");
    if (!spare) throw err;
    log.warn("visual.design_failed", { itemId: item.id, reason: (err as Error).message.slice(0, 200) });
    claims.set(item.id, { businessId: b.business.id, mediaId: spare.id, at: Date.now() });
    return isScreen(spare) ? designProductPost(b, item, spare, headline) : stylePhotoPost(b, item, spare, headline);
  }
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
      const { images: pool, catalog } = await reelPool(businessId, seed, agentRunId, item.id, item.type !== "CAROUSEL");
      const copy = await writePostCopy(b, item, seed, agentRunId, undefined, catalog);
      await progress("Designing your visual...");
      let links: MediaLink[];
      let script: Prisma.InputJsonValue | undefined;
      if (item.type === "CAROUSEL") {
        if (copy.needsRealMedia && !pool.length) {
          await askForRealMedia(b, item);
          throw new AppError("VALIDATION", "This post needs the business's real photos or screenshots", { retryable: false, userMessageKey: "errors.NEEDS_OWNER_MEDIA" });
        }
        await progress("Designing your slides...");
        const c = await designCarousel(b, item, copy, seed, agentRunId);
        links = c.links;
        script = { carousel: c.plan } as Prisma.InputJsonValue;
      } else {
      let visual: MediaFile;
      if (copy.needsRealMedia && !pool.length) {
        // The post shows the business's own product/screens/place: only the owner's real media will do. Never fake it.
        await askForRealMedia(b, item);
        throw new AppError("VALIDATION", "This post needs the business's real photos or screenshots", { retryable: false, userMessageKey: "errors.NEEDS_OWNER_MEDIA" });
      }
      const fromOwner = copy.needsRealMedia || copy.photoRefs.length > 0 || item.goal === "PROMOTE_PRODUCT" || item.goal === "OFFER" || item.goal === "TESTIMONIAL";
      // Usage is read at the last moment, so a post made in parallel is already counted.
      const choice = fromOwner ? choosePhotos(pool, copy.photoRefs, await photoUsage(businessId, item.id)) : null;
      visual = choice ? await designFromPhotos(b, item, choice, copy, { agentRunId }) : await createVisual(b, item, copy, agentRunId);
      links = [{ mediaId: visual.id, role: "main", position: 0 }];
      }
      const version = await prisma.contentVersion.create({
        data: {
          contentItemId, number: await nextVersionNumber(contentItemId), hook: copy.hook, headline: copy.headline, caption: copy.caption, cta: copy.cta,
          hashtags: copy.hashtags.map((h) => h.replace(/^#/, "")), textOverlay: copy.textOverlay, visualPrompt: copy.visualPrompt, createdBy: "AI",
          changeSummary: copy.rationale, script, media: { create: links },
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
  /** Footage the scene used (ai_video / presenter), kept so an edit can reuse it. */
  clipMediaId?: string;
  /** ai_video: the owner's real photo the clip is animated from (the very spot the scene is about). */
  frameId?: string;
}

/** A voiceover line without its delivery tags ("[warmly] …"): what the captions show. */
export function spokenText(line: string): string {
  return westernDigits(line).replace(/\[[^\]]{1,30}\]\s*/g, "").replace(/\s+/g, " ").trim();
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
      const { images, videos, catalog } = await reelPool(businessId, seed, agentRunId);
      // A Reel shows the business's real place and products: with no photo or video of theirs at all, nothing is invented.
      if (!images.length && !videos.length) {
        await askForRealMedia(b, item);
        throw new AppError("VALIDATION", "This Reel needs the business's real photos or videos", { retryable: false, userMessageKey: "errors.NEEDS_OWNER_MEDIA" });
      }
      const targetSec = item.reel?.durationSec && item.reel.durationSec >= 10 ? Math.min(90, item.reel.durationSec) : DEFAULT_REEL_SEC;
      // Cheap early stop (before any writing/voice is paid for) when there is clearly no video budget left.
      if (await hasRealProvider("VIDEO")) {
        const have = (await getCreditBalances(businessId)).VIDEO ?? 0;
        if (have < creditCost("video.second", 8).amount) throw new AppError("INSUFFICIENT_CREDITS", "Not enough VIDEO credits", { details: { type: "VIDEO", have } });
      }
      await progress("Writing your Reel script...");
      const script = await writeReelScript(b, item, seed, { images: images.length, videos: videos.length, targetSec, catalog }, agentRunId);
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

/** The owner's real media a Reel can use, catalogued (described once by vision) with refs img1…/vid1… for the writer. */
async function reelPool(businessId: string, seed: Awaited<ReturnType<typeof latestVersion>>, agentRunId?: string, itemId?: string, withPastPosts = false) {
  const media = await brandMedia(businessId);
  // Only real media the owner attached; a previous version's AI output (the old Reel, its cover) is never a scene.
  const seedReal = seed?.media.filter((m) => (m.media.source !== "GENERATED" || m.media.tags.includes("edited")) && !m.media.deletedAt && !m.media.tags.includes("logo")).map((m) => m.media) ?? [];
  const uniq = (l: MediaFile[]) => l.filter((m, k) => l.findIndex((x) => x.id === m.id) === k);
  const videos = uniq([...seedReal.filter((m) => m.kind === "VIDEO"), ...media.videos]).sort((a, z) => a.createdAt.getTime() - z.createdAt.getTime() || a.id.localeCompare(z.id));
  // Fixed order (upload time) so imgN names the same file in every version and revision.
  const byAge = (a: MediaFile, z: MediaFile) => a.createdAt.getTime() - z.createdAt.getTime() || a.id.localeCompare(z.id);
  // Pictures the owner had edited for a Reel stay available, so an edit is never paid for twice.
  const edited = await prisma.mediaFile.findMany({ where: { businessId, kind: "IMAGE", deletedAt: null, tags: { has: "edited" } }, orderBy: { createdAt: "desc" }, take: 6 });
  let images = uniq([...seedReal.filter((m) => m.kind === "IMAGE"), ...edited, ...media.productImages, ...media.businessImages, ...(withPastPosts ? media.pastPosts : [])]).sort(byAge).slice(-40);
  const past = new Set(media.pastPosts.map((m) => m.id));
  // Like a designer, look through the folder first: what is each photo / screenshot?
  await describeMedia(businessId, images, agentRunId);
  // Freshly described templates leave the pool too.
  images = images.filter((m) => !isTemplate(m));
  if (withPastPosts) for (const m of images) if (past.has(m.id)) m.tags.push(PAST_POST);
  const used = itemId ? await photoUsage(businessId, itemId) : new Map<string, number>();
  const note = (m: MediaFile) => `${isReference(m) ? ", reference only" : isPastPost(m) ? ", their old ad: name it only when no photo shows the subject" : ""}${used.get(m.id) ? ", already used" : ""}`;
  const catalog = [
    ...images.map((m, k) => `img${k + 1} (${mediaView(m) ?? "photo"}${note(m)}): ${m.altText || m.fileName}`),
    ...videos.slice(0, 10).map((m, k) => `vid${k + 1} (video): ${m.altText || m.fileName}`),
  ].join("\n");
  return { images, videos, catalog };
}

const MAX_AI_CLIPS = 3;

const SpokenLinesSchema = z.object({ lines: z.array(z.string()) });

/**
 * Voices misread digits (e.g. "١٤ يوم"), so before recording, numbers are written out as words the way a native
 * speaker of the dialect says them ("أربعتعش يوم", "تمانين شيكل"). Subtitles keep the digits. Best effort.
 */
export async function speakNumbers(ctx: { businessId: string; agent: "REEL_CREATOR"; operation: string; agentRunId?: string }, b: BrandBrain, lines: string[]): Promise<string[]> {
  if (!lines.some(hasDigits)) return lines;
  const { data } = await generateJson(
    { ...ctx, operation: "reel.voiceNumbers" },
    {
      system: "You prepare voiceover text for a text-to-speech voice.",
      prompt: `Rewrite ONLY the numbers in these voiceover lines (digits in any script, prices with ₪, times, dates, percentages, "24/7") as words, exactly as a native speaker says them out loud ${spokenDialect(b)}: the everyday spoken forms, not formal ones (e.g. in Palestinian/'48 Arabic: أربعتعش, تمانين, تسعة الصبح). Keep every other character identical, including [bracket tags] and punctuation. Return the same number of lines, in order.\n${JSON.stringify(lines)}`,
      schema: SpokenLinesSchema,
      schemaName: "spoken_lines",
      effort: "low",
      maxTokens: 1500,
    },
    () => ({ lines }),
  ).catch(() => ({ data: { lines } }));
  return data.lines.length === lines.length ? data.lines : lines;
}

/** Voiceover per scene (sets each scene's real length) + which owner media each scene uses. */
async function planScenes(b: BrandBrain, item: ContentItem, script: ReelScript, targetSec: number, videos: MediaFile[], images: MediaFile[], agentRunId?: string, ownerPicks = false): Promise<RenderScene[]> {
  const durations = planDurations(script, targetSec);
  const voiceOn = await hasRealProvider("VOICE");
  const presenterOn = await hasRealProvider("PRESENTER");
  const speaker = resolveSpeaker(b.business, b.locale);
  let v = 0;
  let im = 0;
  const used = new Set<string>();
  // Photos that only show what the place looks like (an empty shop) are not scenes, unless the owner asked for one.
  const show = postable(images);
  const out: RenderScene[] = [];
  for (const [i, s] of script.scenes.entries()) {
    const scene: RenderScene = { source: s.source, durationSec: durations[i]!, subtitle: spokenText(s.voiceover), headline: s.overlay };
    if (s.source === "presenter" && !presenterOn) scene.source = "ai_video";
    // AI footage is the costly part: at most 3 clips per Reel; past that a scene shows an unused owner picture.
    if (scene.source === "ai_video" && out.filter((x) => x.source === "ai_video").length >= MAX_AI_CLIPS && show.some((m) => !used.has(m.id))) scene.source = "uploaded_image";
    // Plain text slides are only for the end card: a middle "card" shows a real screen not used yet, else footage.
    const isLast = i === script.scenes.length - 1 && script.scenes.length > 1;
    if (scene.source === "card" && !isLast) {
      const unused = show.filter((m) => !used.has(m.id));
      scene.source = unused.length ? "uploaded_image" : "ai_video";
    }
    // The writer names the file that fits the scene (imgN / vidN); otherwise the next one not used yet.
    const ref = /^(img|vid)(\d+)$/.exec((s.mediaRef ?? "").trim());
    const pointed = ref ? (ref[1] === "img" ? images : videos)[Number(ref[2]) - 1] : undefined;
    const named = pointed && (ownerPicks || pointed.kind === "VIDEO" || show.includes(pointed)) ? pointed : undefined;
    const next = (list: MediaFile[], k: number) => list.find((m) => !used.has(m.id)) ?? list[k % list.length];
    if (scene.source === "uploaded_video") {
      const m = named?.kind === "VIDEO" ? named : videos.length ? next(videos, v++) : undefined;
      if (m) scene.mediaId = m.id;
      else scene.source = images.length ? "uploaded_image" : "card";
    }
    // A scene planned around the owner's real media never turns into invented AI footage: no media → a designed card.
    if (scene.source === "uploaded_image") {
      const m = named?.kind === "IMAGE" ? named : show.length ? next(show, im++) : undefined;
      if (m) scene.mediaId = m.id;
      else scene.source = "card";
    }
    // An AI clip is animated from the owner's photo the writer chose for it: their real place, not an invented one.
    if (scene.source === "ai_video" && named?.kind === "IMAGE" && (mediaView(named) ?? "photo") === "photo") scene.frameId = named.id;
    if (scene.mediaId) used.add(scene.mediaId);
    // The end card is always the brand slide with the real logo and the CTA.
    if (i === script.scenes.length - 1 && script.scenes.length > 1) {
      scene.source = "card";
      scene.mediaId = undefined;
      scene.endCard = true;
    }
    out.push(scene);
  }
  if (!voiceOn) return out;
  // Voiceover in the business's voice, recorded as ONE natural take (a person talking, not line-by-line reading),
  // then cut at the pauses between scenes. Each scene lasts exactly as long as its part of the take.
  const ctx = { businessId: b.business.id, agent: "REEL_CREATOR" as const, operation: "reel.voice", agentRunId };
  try {
    const style = `Voice direction: speak ${spokenDialect(b)}, with a natural local accent from the first word to the last. One real person talking to a friend: relaxed, warm and sincere, natural pauses between the lines; not an advertisement, not read aloud, not formal. Say only the lines below; delivery tags in [brackets] are directions, not words.`;
    const lines = await speakNumbers(ctx, b, script.scenes.map((s) => s.voiceover));
    const cuts = await narrateOneTake(ctx, lines, { language: b.locale, voiceId: speaker.voiceId, gender: speaker.gender, style }).catch(async (err) => {
      // The chosen Gemini voice is unavailable (outage, quota): the same language and gender from the other voice service.
      const alt = speaker.voiceId?.startsWith("gemini:") ? voicesFor(b.locale).find((v) => !v.id.startsWith("gemini:") && v.gender === speaker.gender) : undefined;
      if (!alt) throw err;
      log.warn("reel.voice.fallback", { contentItemId: item.id, from: speaker.voiceId, to: alt.id, error: (err as Error).message });
      return narrateOneTake(ctx, lines, { language: b.locale, voiceId: alt.id, gender: speaker.gender, style });
    });
    // The planned length is a ceiling: a take that runs long is played up to 15% faster (still natural).
    const total = cuts.reduce((sum, c, i) => sum + (c ? c.len : out[i]!.durationSec), 0);
    const tempo = Math.min(1.15, total / targetSec);
    if (tempo > 1.01) {
      for (const c of cuts) if (c) { c.bytes = await speedAudio(c.bytes, tempo); c.len /= tempo; }
      log.info("reel.voice.tempo", { contentItemId: item.id, totalSec: Math.round(total * 10) / 10, tempo: Math.round(tempo * 100) / 100 });
    }
    for (const [i, c] of cuts.entries()) {
      if (!c) continue;
      const file = await saveGenerated(b.business.id, { data: c.bytes, mimeType: "audio/mpeg" }, `reel-${item.id}-voice-${i}`, ["reel", "voice"]);
      if (out[i]!.source === "presenter") out[i]!.presenterAudioMediaId = file.id;
      else out[i]!.voiceMediaId = file.id;
      out[i]!.durationSec = Math.min(SCENE_MAX + 3, Math.max(SCENE_MIN, Math.round(c.len * 10) / 10));
    }
  } catch (err) {
    // A Reel without its voice is not the Reel the owner asked for: stop with a clear error instead of rendering it mute.
    log.warn("reel.voice.failed", { contentItemId: item.id, error: (err as Error).message });
    throw new AppError("AI_PROVIDER_ERROR", "The voiceover could not be recorded right now (voice service unavailable). Nothing was published; please try again in a few minutes.");
  }
  return out;
}

/**
 * Synthesizes all scene lines as one continuous take with per-character timing, then cuts it into one clip per
 * scene. Cut points sit halfway through the pause between two lines, so every clip starts and ends in silence.
 * Scenes with no line get null.
 */
async function narrateOneTake(ctx: Parameters<typeof synthesizeVoice>[0], lines: string[], voice: { language: BrandBrain["locale"]; voiceId?: string; gender?: "female" | "male"; style?: string }): Promise<({ bytes: Uint8Array; len: number } | null)[]> {
  let text = "";
  const ranges: ([number, number] | null)[] = lines.map((raw) => {
    const l = raw.trim().replace(/\s+/g, " ");
    if (!l) return null;
    if (text) text += "\n";
    const start = text.length;
    text += l;
    return [start, text.length - 1];
  });
  if (!text) return lines.map(() => null);
  const { audio, alignment } = await synthesizeVoice(ctx, { text: text.slice(0, 4800), language: voice.language as "he" | "en" | "ar", voiceId: voice.voiceId, gender: voice.gender, style: voice.style, timestamps: true });
  return withTempFile(audio.data!, audio.mimeType.includes("wav") ? ".wav" : ".mp3", async (take) => {
    const total = (await mediaDuration(take)) ?? 0;
    const n = alignment?.characters.length ?? 0;
    // Without character timing (e.g. Gemini TTS): estimate each position by text share, then snap every boundary
    // to the nearest real pause so no cut lands inside a word.
    const pauses = !alignment || !n ? await silences(take) : [];
    const snap = (sec: number) => {
      let best: number | null = null;
      for (const [a, b] of pauses) {
        const mid = (a + b) / 2;
        if (Math.abs(mid - sec) < 2.5 && (best === null || Math.abs(mid - sec) < Math.abs(best - sec))) best = mid;
      }
      return best ?? sec;
    };
    // Alignment is per input character; if the vendor normalised the text, map positions proportionally.
    const at = (idx: number, which: "startSec" | "endSec") => {
      if (!alignment || !n) return snap((idx / text.length) * total);
      const k = Math.min(n - 1, Math.round((idx * (n - 1)) / Math.max(1, text.length - 1)));
      return alignment[which][k] ?? 0;
    };
    const spoken = ranges.map((r) => (r ? { from: at(r[0], "startSec"), to: at(r[1], "endSec") } : null));
    const idx = spoken.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
    const bounds = new Map<number, [number, number]>();
    for (const [j, i] of idx.entries()) {
      const prev = j > 0 ? spoken[idx[j - 1]!]! : null;
      const next = j < idx.length - 1 ? spoken[idx[j + 1]!]! : null;
      const from = prev ? (prev.to + spoken[i]!.from) / 2 : 0;
      const to = next ? (spoken[i]!.to + next.from) / 2 : Math.max(total, spoken[i]!.to + 0.3);
      bounds.set(i, [from, to]);
    }
    const dir = await mkdtemp(join(tmpdir(), "mm-cut-"));
    try {
      const out: ({ bytes: Uint8Array; len: number } | null)[] = [];
      for (let i = 0; i < lines.length; i++) {
        const bnd = bounds.get(i);
        if (!bnd) {
          out.push(null);
          continue;
        }
        const p = join(dir, `s${i}.mp3`);
        await cutAudio(take, bnd[0], bnd[1], p);
        out.push({ bytes: new Uint8Array(await readFile(p)), len: bnd[1] - bnd[0] });
      }
      return out;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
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

async function startReelRender(b: BrandBrain, item: ContentItem, version: ContentVersion, script: ReelScript, plan: RenderScene[], images: MediaFile[], agentRunId?: string, reuse?: Map<number, string>) {
  const businessId = b.business.id;
  const videoOn = await hasRealProvider("VIDEO");
  const tier = (await getEntitlements(businessId)).planKey ?? undefined;
  const jobs: ReelSceneJob[] = [];
  const photos = postable(images.filter((m) => (mediaView(m) ?? "photo") === "photo"));
  // All footage or none: a Reel whose people scenes silently fall back to stills looks broken. Check the
  // video credits for every clip up front and stop with a clear "top up" error instead.
  if (videoOn) {
    const needed = plan.filter((sc, k) => sc.source === "ai_video" && !reuse?.has(k)).reduce((a, sc) => a + creditCost("video.second", Math.ceil(sc.durationSec)).amount, 0);
    const have = (await getCreditBalances(businessId)).VIDEO ?? 0;
    if (needed > have) throw new AppError("INSUFFICIENT_CREDITS", "Not enough VIDEO credits", { details: { type: "VIDEO", needed, have } });
  }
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
      // An unchanged scene of an edited Reel keeps its footage (no new render, no credits).
      const kept = reuse?.get(i);
      if (kept) {
        jobs.push({ scene: i, kind: "VIDEO", providerKey: "reuse", jobId: "reuse", mediaId: kept });
        continue;
      }
      // Start frame: the owner's real photo when there is one, so the AI animates *their* product / place.
      // Only a real camera photo can be a start frame: an animated screenshot turns into fake hands holding fake phones.
      // The photo the writer chose for this scene; else the next photo no other scene uses.
      const usedFrames = new Set(plan.map((p) => p.frameId ?? p.mediaId).filter(Boolean));
      const frame = images.find((m) => m.id === scene.frameId) ?? photos.find((m) => !usedFrames.has(m.id)) ?? (photos.length ? photos[im++ % photos.length]! : null);
      if (frame) scene.frameId = frame.id;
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
          prompt: clipPrompt(b, script.scenes[i]!.visual),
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
    // reel.durationSec stays the planned target (the next regeneration aims for it again); the real length is on the video file.
    data: { hasVoiceover: plan.some((s) => s.voiceMediaId), hasPresenter: plan.some((s) => s.source === "presenter"), renderJobId: jobs.map((j) => j.jobId).join(",").slice(0, 500) || null },
  });
  if (jobs.some((j) => !j.mediaId)) {
    await dispatch("reel.render", { businessId, contentItemId: item.id, versionId: version.id, startedAt: Date.now(), jobs }, { delayMs: 8000 });
    return { versionId: version.id, mode: "rendering", clips: jobs.length };
  }
  const clips = Object.fromEntries(jobs.filter((j) => j.mediaId).map((j) => [String(j.scene), j.mediaId!]));
  await dispatch("reel.compose", { businessId, contentItemId: item.id, versionId: version.id, clips });
  return { versionId: version.id, mode: "composing" };
}

const RENDER_TIMEOUT_MS = 30 * 60_000;

/** The generated-footage brief: the scene, the local look, and the physical-realism rules. */
function clipPrompt(b: BrandBrain, visual: string, avoid?: string): string {
  return `${visual}. Vertical 9:16 shot for an Instagram Reel by ${b.business.name}. People and places look like ${b.business.city ? `${b.business.city} and its surroundings` : "the business's own city"}: real, local, authentic, not stock footage. Cinema camera look, natural light, shallow depth of field, one smooth motivated camera move, natural expressions. Physically correct and simple: natural hands and anatomy, objects used the way people really use them (a phone held to the ear shows its back to the camera; phone and computer screens are never visible or face away). No text, captions, logos or screens in frame.${avoid ? ` Avoid exactly this mistake from a previous take: ${avoid}.` : ""}`;
}

const ClipReviewSchema = z.object({ ok: z.boolean(), problem: z.string().describe("empty when ok; otherwise the visible mistake in a few words") });

/**
 * Quality control on a generated clip, like an editor checking the rushes: three frames are checked for what
 * gives AI footage away (visible/fake screens or text, wrong hands or anatomy, objects used impossibly).
 * Best effort: when the check itself fails, the clip is accepted.
 */
async function reviewClip(businessId: string, clip: MediaFile, visual: string): Promise<{ ok: boolean; problem: string }> {
  try {
    const bytes = await readMediaBytes(clip);
    const frames = await withTempFile(bytes, ".mp4", async (path) => {
      const len = (await mediaDuration(path)) ?? 4;
      const out: { data: Uint8Array; mimeType: string }[] = [];
      for (const at of [0.2, 0.5, 0.85]) {
        const jpg = `${path}-${at}.jpg`;
        await extractCover(path, jpg, Math.max(0, len * at));
        out.push({ data: new Uint8Array(await readFile(jpg)), mimeType: "image/jpeg" });
      }
      return out;
    });
    const { data } = await generateJson(
      { businessId, agent: "REEL_CREATOR", operation: "reel.review" },
      {
        system: "You are a strict video editor checking AI-generated footage before it goes into a brand's Instagram Reel.",
        prompt: `Three frames from one clip. Intended shot: "${visual}". Reject (ok=false) only for a clearly visible mistake a viewer would notice: a phone/computer screen facing the camera or showing content while held to the ear, readable or garbled text or logos, deformed hands/fingers/faces, objects used in a physically impossible way, or a shot that clearly does not match the intended one. The people must match the intended shot: if it describes a woman/girl/female professional (in any language) and the clip shows a man, or the reverse, or a clearly different age or setting, reject it and name it. Otherwise ok=true.`,
        schema: ClipReviewSchema,
        schemaName: "clip_review",
        images: frames,
        effort: "low",
        maxTokens: 800,
      },
      () => ({ ok: true, problem: "" }),
    );
    return data;
  } catch (err) {
    log.warn("reel.clip.review_failed", { error: (err as Error).message });
    return { ok: true, problem: "" };
  }
}

/** reel.render job: polls each unfinished clip once; re-enqueues itself until every clip is ready (or failed). */
export async function pollReelRender(p: JobPayloads["reel.render"]) {
  const jobs = p.jobs.map((j) => ({ ...j }));
  for (const j of jobs) {
    if (j.mediaId || j.error) continue;
    try {
      const status = j.kind === "PRESENTER" ? await pollPresenter(j.providerKey, j.jobId) : await pollVideo(j.providerKey, j.jobId);
      if (status.state === "succeeded" && status.result) {
        const clip = await saveGenerated(p.businessId, status.result, `reel-${p.contentItemId}-scene-${j.scene}`, ["reel", "clip"]);
        const visual = (await sceneVisual(p.versionId, j.scene)) ?? "";
        const review = j.kind === "VIDEO" && !j.retried ? await reviewClip(p.businessId, clip, visual) : { ok: true, problem: "" };
        if (!review.ok) {
          // One re-take with the mistake named; if that also fails review, the second take is used anyway.
          log.warn("reel.clip.rejected", { contentItemId: p.contentItemId, scene: j.scene, problem: review.problem });
          try {
            const b = await loadBrandBrain(p.businessId);
            const seconds = j.charged?.units ?? 5;
            const job = await submitVideo(
              { businessId: p.businessId, agent: "REEL_CREATOR", operation: "reel.video", credit: { op: "video.second", units: seconds } },
              { mode: "text-to-video", prompt: clipPrompt(b, visual, review.problem), durationSec: seconds, aspectRatio: "9:16", tier: (await getEntitlements(p.businessId)).planKey ?? undefined },
            );
            Object.assign(j, { providerKey: job.providerKey, jobId: job.jobId, retried: true, charged: { op: "video.second", units: seconds } });
            continue;
          } catch (err) {
            log.warn("reel.clip.retake_failed", { contentItemId: p.contentItemId, scene: j.scene, error: (err as Error).message });
          }
        }
        j.mediaId = clip.id;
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

/**
 * The Reel's sound design: an instrumental bed written for this Reel (cached on the version, so a re-compose
 * doesn't pay again) and a soft transition swoosh (made once per business; a built-in one when the vendor can't).
 * Both are optional: without them the Reel is voice-only.
 */
async function reelSound(b: BrandBrain, p: JobPayloads["reel.compose"], workDir: string, totalSec: number): Promise<{ musicPath?: string; whooshPath?: string }> {
  const businessId = p.businessId;
  const ctx = { businessId, agent: "REEL_CREATOR" as const, agentRunId: undefined };
  const out: { musicPath?: string; whooshPath?: string } = {};
  const version = await prisma.contentVersion.findUnique({ where: { id: p.versionId }, select: { script: true } });
  const script = (version?.script ?? {}) as { music?: string; musicMediaId?: string };
  try {
    let music = script.musicMediaId ? await prisma.mediaFile.findFirst({ where: { id: script.musicMediaId, businessId, deletedAt: null } }) : null;
    if (!music && (await hasRealProvider("VOICE"))) {
      const audio = await generateAudioAsset({ ...ctx, operation: "reel.music" }, "music", {
        prompt: `Instrumental background music for an Instagram Reel by ${b.business.name} (${b.business.industry ?? "small business"}). Mood and arc: ${script.music ?? "warm, modern, optimistic"}. Tasteful and modern, light percussion, leaves clear room for a voiceover, clean ending. No vocals.`,
        durationSec: Math.ceil(totalSec) + 2,
      });
      music = await saveGenerated(businessId, audio, `reel-${p.contentItemId}-music`, ["reel", "music"]);
      await prisma.contentVersion.update({ where: { id: p.versionId }, data: { script: { ...(version!.script as Prisma.JsonObject), musicMediaId: music.id } } });
    }
    if (music) {
      out.musicPath = join(workDir, "music.mp3");
      await writeFile(out.musicPath, await readMediaBytes(music));
    }
  } catch (err) {
    log.warn("reel.music.failed", { contentItemId: p.contentItemId, error: (err as Error).message });
  }
  try {
    let sfx = await prisma.mediaFile.findFirst({ where: { businessId, tags: { has: "sfx-whoosh" }, deletedAt: null } });
    if (!sfx && (await hasRealProvider("VOICE"))) {
      const audio = await generateAudioAsset({ ...ctx, operation: "reel.sfx" }, "sfx", { prompt: "very soft, clean, modern UI swoosh transition for motion graphics, airy, short, no impact", durationSec: 0.8 }).catch(() => null);
      if (audio) sfx = await saveGenerated(businessId, audio, "sfx-whoosh", ["sfx-whoosh"]);
    }
    out.whooshPath = join(workDir, sfx ? "whoosh.mp3" : "whoosh.wav");
    if (sfx) await writeFile(out.whooshPath, await readMediaBytes(sfx));
    else await synthWhoosh(out.whooshPath);
  } catch (err) {
    out.whooshPath = undefined;
    log.warn("reel.sfx.failed", { contentItemId: p.contentItemId, error: (err as Error).message });
  }
  return out;
}

async function sceneVisual(versionId: string, scene: number): Promise<string | null> {
  const v = await prisma.contentVersion.findUnique({ where: { id: versionId }, select: { script: true } });
  return ((v?.script as { scenes?: { visual?: string }[] } | null)?.scenes?.[scene]?.visual) ?? null;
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
  // Counted before the heavy work: when a first try killed the process (memory), the next one skips the browser.
  const row = await prisma.contentVersion.findUniqueOrThrow({ where: { id: p.versionId }, select: { script: true } });
  const tries = Number((row.script as { composeTries?: number } | null)?.composeTries) || 0;
  await prisma.contentVersion.update({ where: { id: p.versionId }, data: { script: { ...((row.script ?? {}) as Prisma.JsonObject), composeTries: tries + 1 } } });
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
    let look: Awaited<ReturnType<typeof brandLook>> | undefined;
    // Screen moments and the end card are filmed as real motion design when a local Chrome is available.
    let studio = (tries > 0 ? null : undefined) as MotionStudio | null | undefined;
    const motion = async () => (studio === undefined ? (studio = await openMotionStudio()) : studio);
    try {
    for (const [i, s] of plan.entries()) {
      const clip = await owned(p.clips[String(i)]);
      const media = clip ?? (await owned(s.mediaId));
      let kind: ComposeScene["kind"] = "image";
      let path = join(workDir, `scene-${i}.png`);
      let loaded = false;
      let layers: ComposeScene["layers"];
      let designed = false;
      if (media) {
        try {
          const bytes = await readMediaBytes(media);
          const view = media.kind === "IMAGE" ? mediaView(media) : null;
          if (media.kind === "VIDEO") {
            kind = "video";
            path = join(workDir, `scene-${i}.mp4`);
            await writeFile(path, bytes);
          } else if (view && view !== "photo" && view !== "template") {
            // A real screenshot → designed product shot (device on the brand backdrop, headline above, motion).
            look ??= await brandLook(b.business.id).catch(() => null);
            const surf = brandSurface(b.profile?.brandColors ?? []);
            const st = canFilmScreens() ? await motion() : null;
            if (st) {
              try {
                const out = join(workDir, `scene-${i}.mp4`);
                await st.screenScene({ image: bytes, view, headline: s.headline || b.business.name, accent: surf.accent, ink: surf.ink, rtl: b.locale !== "en", look, durationSec: s.durationSec, outPath: out });
                kind = "video";
                path = out;
                designed = true;
              } catch (err) {
                log.warn("reel.motion.screen_failed", { scene: i, error: (err as Error).message });
              }
            }
            if (!designed) {
            const shot = await renderScreenScene({ image: bytes, view, headline: s.headline || b.business.name, ...brandSurface(b.profile?.brandColors ?? []), rtl: b.locale !== "en", dir: workDir, key: `scene-${i}`, look });
            path = shot.base;
            layers = shot.layers;
            designed = true;
            }
          } else await writeFile(path, await toPng(bytes));
          loaded = true;
        } catch (err) {
          log.warn("reel.compose.media_unavailable", { scene: i, error: (err as Error).message });
        }
      }
      if (!loaded && s.endCard) {
        const st = await motion();
        if (st) {
          try {
            look ??= await brandLook(b.business.id).catch(() => null);
            const surf = brandSurface(b.profile?.brandColors ?? []);
            const out = join(workDir, `scene-${i}.mp4`);
            await st.endCard({ businessName: b.business.name, cta: s.headline || undefined, site, logo: logoPng, accent: surf.accent, ink: surf.ink, rtl: b.locale !== "en", look, durationSec: s.durationSec, outPath: out });
            kind = "video";
            path = out;
            loaded = designed = true;
          } catch (err) {
            log.warn("reel.motion.endcard_failed", { scene: i, error: (err as Error).message });
          }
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
          background: s.endCard ? (look ??= await brandLook(b.business.id).catch(() => null))?.base : undefined,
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
      scenes.push({ kind, path, layers, durationSec: s.durationSec, clipAudio: s.source === "presenter" && !!clip, subtitle: s.endCard ? undefined : s.subtitle, headline: loaded && !designed ? s.headline : undefined, voicePath });
    }
    } finally {
      await studio?.close();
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
      const total = scenes.reduce((a, x) => a + x.durationSec, 0);
      const { musicPath, whooshPath } = await reelSound(b, p, workDir, total);
      let { durationSec } = await composeReel({ scenes, workDir, outPath, logoPath, rtl: b.locale !== "en", accent: b.profile?.brandColors?.[0], musicPath, whooshPath });
      // The planned length is a hard ceiling: a cut that still runs a little long plays up to 8% faster.
      const ceiling = reel?.durationSec && reel.durationSec >= 10 ? reel.durationSec : DEFAULT_REEL_SEC;
      if (durationSec > ceiling + 0.2) {
        const factor = Math.min(1.08, durationSec / ceiling);
        const fast = join(workDir, "final-fast.mp4");
        await speedVideo(outPath, fast, factor);
        await rename(fast, outPath);
        durationSec = Math.round((durationSec / factor) * 10) / 10;
      }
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
    // Remember which footage each scene used, so an edit can keep the scenes it does not touch.
    const withClips = plan.map((sc, i) => (p.clips[String(i)] ? { ...sc, clipMediaId: p.clips[String(i)] } : sc));
    const v = await prisma.contentVersion.findUnique({ where: { id: p.versionId }, select: { script: true } });
    await prisma.contentVersion.update({ where: { id: p.versionId }, data: { script: { ...((v?.script ?? {}) as Prisma.JsonObject), render: withClips as unknown as Prisma.InputJsonValue } } });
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
  // An edited Reel continues the change-request conversation of the round it came from.
  const last = await prisma.approval.findFirst({ where: { contentItemId, decision: "CHANGES_REQUESTED" }, orderBy: { createdAt: "desc" }, select: { id: true, versionId: true } });
  const edited = await prisma.contentVersion.findUnique({ where: { id: versionId }, select: { changeRequest: true } });
  await submitForApproval(contentItemId, { fromStatus: "GENERATING", previousApprovalId: edited?.changeRequest && last ? last.id : undefined });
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
  // Already GENERATING = this same job is running again after its worker died: carry on instead of getting stuck.
  if (item.status !== "GENERATING") await setStatus(item, "GENERATING", { lastError: null });
  try {
    const b = await loadBrandBrain(p.businessId);
    if (item.type === "REEL") return await reviseReel(b, item, current, p);
    const { images, catalog } = await reelPool(p.businessId, current, undefined, item.id, item.type !== "CAROUSEL");
    const imageCount = current.media.filter((m) => m.role === "main" || m.role === "slide").length;
    const rev = await reviseContent(b, item, current, p.request, undefined, catalog, imageCount);
    const regenerate = p.regenerateVisual || rev.regenerateVisual;
    let mediaLinks = current.media.map((m) => ({ mediaId: m.mediaId, role: m.role, position: m.position }));
    let script: Prisma.InputJsonValue | undefined = (current.script as Prisma.InputJsonValue | null) ?? undefined;
    const ownerPick = images[Number(/^img(\d+)$/.exec(rev.ownerMediaRef?.trim() ?? "")?.[1]) - 1];
    if (item.type === "CAROUSEL") {
      // Slides are re-planned from the revised text (local design, no AI image): what the owner sees matches what is published.
      const prev = (current.script as { carousel?: CarouselPlan } | null)?.carousel;
      const c = await designCarousel(b, item, rev, current, undefined,
        `Owner's change request: ${p.request}${prev ? `\nCurrent slides (keep them as they are unless the request or the revised text changes them): ${JSON.stringify(prev)}` : ""}`);
      mediaLinks = c.links;
      script = { carousel: c.plan } as Prisma.InputJsonValue;
    } else if (ownerPick || regenerate) {
      // A new picture, designed from the owner's real photos. The photo named by the editor wins; otherwise one that
      // neither this post's current picture nor another post shows.
      const shown = new Set(current.media.flatMap((m) => [m.mediaId, ...m.media.tags.filter((t) => t.startsWith("from:")).map((t) => t.slice(5))]));
      const choice: PhotoChoice<MediaFile> | null = ownerPick
        ? { hero: ownerPick, support: [], spare: isPastPost(ownerPick) ? null : ownerPick }
        : choosePhotos(images, [], await photoUsage(p.businessId, item.id), shown);
      const text = { visualPrompt: rev.visualPrompt, headline: rev.headline, textOverlay: rev.textOverlay };
      const visual = choice ? await designFromPhotos(b, item, choice, text, { request: p.request }) : await createVisual(b, item, text);
      mediaLinks = [{ mediaId: visual.id, role: "main", position: 0 }];
    }
    const version = await prisma.contentVersion.create({
      data: {
        contentItemId: item.id, number: current.number + 1, hook: rev.hook, headline: rev.headline, caption: rev.caption, cta: rev.cta,
        hashtags: rev.hashtags.map((h) => h.replace(/^#/, "")), textOverlay: rev.textOverlay, visualPrompt: rev.visualPrompt,
        script, changeRequest: p.request, changeSummary: rev.changeSummary, createdBy: "AI",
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

/**
 * A change request on a Reel edits the Reel itself: the editor rewrites only the scenes asked about (e.g. swaps
 * a wrong screenshot for the right one), the narration is re-recorded, unchanged footage is reused, and the
 * Reel is re-rendered. The owner gets the new version for approval when it is ready.
 */
async function reviseReel(b: BrandBrain, item: ContentItem, current: NonNullable<Awaited<ReturnType<typeof latestVersion>>>, p: { businessId: string; contentItemId: string; approvalId?: string; request: string }) {
  const { images, videos, catalog } = await reelPool(p.businessId, current);
  const raw = (current.script ?? {}) as { scenes?: { visual?: string; source?: string; mediaRef?: string }[]; render?: RenderScene[]; music?: string; musicMediaId?: string };
  // Name each scene's file as it is in today's catalog (by the file it really showed), so the editor sees the true picture.
  const refOf = (id?: string) => {
    const ii = images.findIndex((m) => m.id === id);
    if (ii >= 0) return `img${ii + 1}`;
    const vi = videos.findIndex((m) => m.id === id);
    return vi >= 0 ? `vid${vi + 1}` : undefined;
  };
  const old = { ...raw, scenes: raw.scenes?.map((sc, k) => { const r = refOf(raw.render?.[k]?.mediaId); return r ? { ...sc, mediaRef: r } : sc; }) };
  const rev = await reviseReelScript(b, item, { ...current, script: old as unknown as Prisma.JsonObject }, p.request, catalog);
  const sameFilm = !rev.imageEdits?.length && JSON.stringify((old.scenes ?? []).map((x) => ({ ...x }))) === JSON.stringify(rev.scenes);
  const createVersion = async () => {
    const version = await prisma.contentVersion.create({
    data: {
      contentItemId: item.id, number: current.number + 1, hook: rev.hook, caption: rev.caption, cta: rev.cta,
      hashtags: rev.hashtags.map((h) => h.replace(/^#/, "")), headline: current.headline, textOverlay: rev.scenes.map((s) => s.overlay).join(" | "),
      visualPrompt: rev.thumbnailPrompt, createdBy: "AI", changeRequest: p.request, changeSummary: rev.changeSummary,
      script: {
        scenes: rev.scenes, voiceover: rev.voiceoverScript, subtitles: rev.subtitles, music: rev.musicSuggestion, durationSec: rev.durationSec,
        // Same music brief → same music track.
        ...(old.musicMediaId && old.music === rev.musicSuggestion ? { musicMediaId: old.musicMediaId } : {}),
      } as Prisma.InputJsonValue,
    },
  });
  await prisma.contentItem.update({ where: { id: item.id }, data: { currentVersionId: version.id } });
  if (p.approvalId) {
    await prisma.approvalMessage.create({ data: { approvalId: p.approvalId, author: "AI", body: rev.replyToOwner, meta: { versionId: version.id, changeSummary: rev.changeSummary } } });
  }
    return version;
  };
  // Only the caption/hashtags changed → same video, no re-render.
  if (sameFilm && current.media.length) {
    const version = await createVersion();
    await prisma.contentMedia.createMany({ data: current.media.map((m) => ({ versionId: version.id, mediaId: m.mediaId, role: m.role, position: m.position })) });
    await prisma.contentVersion.update({ where: { id: version.id }, data: { script: { ...(version.script as Prisma.JsonObject), render: (old.render ?? []) as unknown as Prisma.InputJsonValue } } });
    await submitForApproval(item.id, { fromStatus: "GENERATING", previousApprovalId: p.approvalId });
    return { versionId: version.id };
  }
  // Footage of the previous version, by the shot it shows: an unchanged shot keeps its clip.
  const clipByVisual = new Map<string, string>();
  // Older versions didn't record their clips: fall back to the latest clip file rendered for that scene index.
  const files = await prisma.mediaFile.findMany({ where: { businessId: p.businessId, fileName: { startsWith: `reel-${item.id}-scene-` }, deletedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, fileName: true } });
  const latestClip = (k: number) => files.find((f) => Number(/scene-(\d+)/.exec(f.fileName)?.[1]) === k)?.id;
  for (const [k, sc] of (old.scenes ?? []).entries()) {
    const clip = old.render?.[k]?.clipMediaId ?? latestClip(k);
    if (clip && sc.visual && sc.source === "ai_video") clipByVisual.set(sc.visual, clip);
  }
  const reuse = new Map<number, string>();
  for (const [i, sc] of rev.scenes.entries()) {
    const clip = sc.source === "ai_video" ? clipByVisual.get(sc.visual) : undefined;
    if (clip) reuse.set(i, clip);
  }
  // Reused footage passes the same check as new footage (e.g. a man where the shot asks for a woman is re-shot).
  await Promise.all([...reuse].map(async ([i, id]) => {
    const file = await prisma.mediaFile.findUnique({ where: { id } });
    const verdict = file ? await reviewClip(p.businessId, file, rev.scenes[i]!.visual) : { ok: false, problem: "missing" };
    if (!verdict.ok) {
      log.info("reel.reuse.rejected", { contentItemId: item.id, scene: i, problem: verdict.problem });
      reuse.delete(i);
    }
  }));
  const reelRow = await prisma.reel.findUnique({ where: { contentItemId: item.id }, select: { durationSec: true } });
  const targetSec = reelRow?.durationSec && reelRow.durationSec >= 10 ? Math.min(90, reelRow.durationSec) : DEFAULT_REEL_SEC;
  // The owner asked to change what their own picture shows: edit that picture (same layout), and use the edit in its place.
  for (const e of rev.imageEdits ?? []) {
    const k = Number(/^img(\d+)$/.exec(e.mediaRef.trim())?.[1]) - 1;
    const src = images[k];
    if (!src) continue;
    try {
      const out = await editImage({ businessId: p.businessId, agent: "REEL_CREATOR", operation: "reel.imageEdit" }, { image: { data: await readMediaBytes(src), mimeType: src.mimeType }, instruction: e.instruction });
      const pic = out.images[0];
      if (!pic) continue;
      const file = await saveGenerated(p.businessId, pic, `${src.fileName.replace(/\.[^.]+$/, "")}-edited`, ["edited", ...src.tags.filter((t) => t.startsWith("view:"))]);
      images[k] = await prisma.mediaFile.update({ where: { id: file.id }, data: { altText: `${src.altText ?? src.fileName} (edited: ${e.instruction})`.slice(0, 900) } });
    } catch (err) {
      log.warn("reel.image_edit.failed", { contentItemId: item.id, error: (err as Error).message });
      throw new AppError("AI_PROVIDER_ERROR", "Editing the picture failed. Please try again in a few minutes.");
    }
  }
  const plan = await planScenes(b, item, rev, targetSec, videos, images, undefined, true);
  // Only now (edits and narration done) the new version and the reply to the owner exist.
  const version = await createVersion();
  await prisma.reel.update({ where: { contentItemId: item.id }, data: { renderStatus: "RUNNING" } });
  return startReelRender(b, item, version, rev, plan, images, undefined, reuse);
}

export { log as productionLog };
