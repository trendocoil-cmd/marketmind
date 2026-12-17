import { AppError, PUBLISHABLE, createLogger, type ContentStatus, type PublishKind } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { audit } from "./audit";
import type { Actor } from "./content/workflow";
import { dispatch } from "./jobs/dispatch";
import { mediaUrl } from "./media";
import { alertAdmins, notify } from "./notifications";
import { assertCan } from "./permissions";
import { activeConnection, credentialsOf, markExpired, socialProvider } from "./social/connections";

/**
 * Social Media Manager (publishing side).
 *  - cron.dispatchScheduled (every minute): claims due SCHEDULED items atomically and enqueues publish jobs.
 *  - publish.content: publishes one item; retried 3× with backoff; on final failure → FAILED + owner notification + admin alert.
 */
const log = createLogger("publishing");

export async function dispatchDueContent(now = new Date()) {
  const due = await prisma.contentItem.findMany({ where: { status: "SCHEDULED", scheduledAt: { lte: now } }, select: { id: true, businessId: true }, take: 200, orderBy: { scheduledAt: "asc" } });
  let dispatched = 0;
  for (const item of due) {
    if (await startPublish(item.businessId, item.id, "SCHEDULED")) dispatched++;
  }
  return { due: due.length, dispatched };
}

/** Atomically claim the item (status → PUBLISHING) so two schedulers can never publish it twice. */
async function startPublish(businessId: string, contentItemId: string, from: ContentStatus): Promise<boolean> {
  const connection = await activeConnection(businessId);
  const claimed = await prisma.contentItem.updateMany({ where: { id: contentItemId, status: from }, data: { status: "PUBLISHING", lastError: null } });
  if (claimed.count === 0) return false;
  if (!connection) {
    await prisma.contentItem.update({ where: { id: contentItemId }, data: { status: "FAILED", lastError: "errors.SOCIAL_NOT_CONNECTED" } });
    const item = await prisma.contentItem.findUnique({ where: { id: contentItemId } });
    await notify({ businessId, type: "PUBLISH_FAILED", audience: "owners", link: `/app/content/${contentItemId}`, vars: { title: item?.title ?? "", reason: "Instagram not connected" } });
    return false;
  }
  const publication = await prisma.publication.create({ data: { contentItemId, connectionId: connection.id, platform: connection.platform, status: "QUEUED" } });
  try {
    await dispatch("publish.content", { businessId, contentItemId, publicationId: publication.id }, { jobId: `publish:${publication.id}` });
  } catch (err) {
    // Could not queue the job: release the claim so the next scheduler tick (or the owner) can try again,
    // instead of leaving the item stuck in PUBLISHING forever.
    await prisma.publication.update({ where: { id: publication.id }, data: { status: "FAILED" } }).catch(() => undefined);
    await prisma.contentItem.updateMany({ where: { id: contentItemId, status: "PUBLISHING" }, data: { status: from } });
    throw err;
  }
  return true;
}

/** "Publish now" / "Retry" from the UI. Only approved content can be published. */
export async function publishNow(actor: Actor, contentItemId: string) {
  assertCan(actor.role, "content.publish");
  const item = await prisma.contentItem.findFirst({ where: { id: contentItemId, businessId: actor.businessId } });
  if (!item) throw new AppError("NOT_FOUND", "Content not found");
  if (!PUBLISHABLE.includes(item.status as ContentStatus)) throw new AppError("CONFLICT", "Content must be approved before publishing", { userMessageKey: "errors.INVALID_STATUS" });
  // A FAILED item may only be retried if it had been approved before (it has a SUCCEEDED-or-attempted publication or an APPROVED decision).
  if (item.status === "FAILED") {
    const approved = await prisma.approval.findFirst({ where: { contentItemId, decision: "APPROVED" } });
    if (!approved) throw new AppError("CONFLICT", "Content was never approved", { userMessageKey: "errors.INVALID_STATUS" });
  }
  await audit({ action: item.status === "FAILED" ? "publish.retry" : "publish.now", actorId: actor.userId, businessId: actor.businessId, targetType: "ContentItem", targetId: contentItemId });
  const ok = await startPublish(actor.businessId, contentItemId, item.status as ContentStatus);
  if (!ok) throw new AppError("SOCIAL_NOT_CONNECTED", "Instagram is not connected");
}

function publishKind(type: string, isVideo: boolean, mediaCount: number): PublishKind {
  if (type === "REEL") return "REEL";
  if (type === "STORY") return isVideo ? "STORY_VIDEO" : "STORY_IMAGE";
  if (type === "CAROUSEL" || mediaCount > 1) return "CAROUSEL";
  return "IMAGE";
}

export function composeCaption(v: { caption: string | null; hashtags: string[] }): string {
  const caption = (v.caption ?? "").trim();
  const tags = v.hashtags.filter(Boolean).map((h) => `#${h.replace(/^#/, "").replace(/\s+/g, "")}`);
  const already = tags.filter((t) => caption.includes(t));
  const add = tags.filter((t) => !already.includes(t)).slice(0, 30);
  return [caption, add.length ? `\n\n${add.join(" ")}` : ""].join("").slice(0, 2200);
}

export async function publishContent(p: { businessId: string; contentItemId: string; publicationId: string }, attempt: number) {
  const publication = await prisma.publication.findUniqueOrThrow({ where: { id: p.publicationId }, include: { connection: true } });
  if (publication.status === "SUCCEEDED") return { externalId: publication.externalId };
  const item = await prisma.contentItem.findFirstOrThrow({
    where: { id: p.contentItemId, businessId: p.businessId },
    include: { currentVersion: { include: { media: { include: { media: true }, orderBy: { position: "asc" } } } }, reel: true },
  });
  // Safety net: the state machine guarantees approval, but double-check there is an approved decision.
  const approved = await prisma.approval.findFirst({ where: { contentItemId: item.id, decision: "APPROVED" } });
  if (!approved) throw new AppError("CONFLICT", "Refusing to publish unapproved content", { retryable: false });
  if (item.status !== "PUBLISHING") throw new AppError("CONFLICT", `Unexpected status ${item.status}`, { retryable: false });
  if (publication.connection.status !== "CONNECTED") throw new AppError("SOCIAL_TOKEN_EXPIRED", "Instagram connection is not active", { retryable: false });

  const version = item.currentVersion;
  if (!version) throw new AppError("CONFLICT", "No content version", { retryable: false });
  const mainMedia = version.media.filter((m) => m.role === "main" || m.role === "slide").map((m) => m.media);
  if (!mainMedia.length) throw new AppError("PUBLISH_FAILED", "Content has no media", { retryable: false, userMessageKey: "errors.PUBLISH_NO_MEDIA" });
  // Never publish part of a carousel: Instagram needs 2–10 slides, and a one-image "carousel" is not what was approved.
  if (item.type === "CAROUSEL" && mainMedia.length < 2) throw new AppError("PUBLISH_FAILED", "Carousel has fewer than 2 slides", { retryable: false, userMessageKey: "errors.CAROUSEL_NEEDS_SLIDES" });
  const cover = version.media.find((m) => m.role === "cover")?.media;

  await prisma.publication.update({ where: { id: publication.id }, data: { status: "RUNNING", attempts: attempt } });
  try {
    const result = await socialProvider(publication.platform).publish(credentialsOf(publication.connection), {
      kind: publishKind(item.type, mainMedia[0]!.kind === "VIDEO", mainMedia.length),
      mediaUrls: await Promise.all(mainMedia.map((m) => mediaUrl(m, 4 * 3600))),
      caption: item.type === "STORY" ? undefined : composeCaption(version),
      coverUrl: cover ? await mediaUrl(cover, 4 * 3600) : undefined,
      shareToFeed: item.reel?.shareToFeed ?? true,
    });
    const now = new Date();
    await prisma.$transaction([
      prisma.publication.update({ where: { id: publication.id }, data: { status: "SUCCEEDED", externalId: result.externalId, permalink: result.permalink, publishedAt: now, lastError: null, errorCode: null } }),
      prisma.contentItem.update({ where: { id: item.id }, data: { status: "PUBLISHED", publishedAt: now, lastError: null } }),
    ]);
    await prisma.mediaFile.updateMany({ where: { id: { in: mainMedia.map((m) => m.id) } }, data: { tags: { push: "published" } } });
    await audit({ action: "content.published", businessId: p.businessId, targetType: "ContentItem", targetId: item.id, metadata: { externalId: result.externalId, platform: publication.platform } });
    await notify({ businessId: p.businessId, type: "CONTENT_PUBLISHED", audience: "owners", link: result.permalink ?? `/app/content/${item.id}`, vars: { title: item.title ?? "" } });
    // First metrics snapshot after a few hours; the 6-hourly cron keeps collecting afterwards.
    await dispatch("analytics.fetchContent", { businessId: p.businessId, contentItemId: item.id }, { delayMs: 3 * 3600_000 });
    return result;
  } catch (err) {
    const e = err instanceof AppError ? err : new AppError("PUBLISH_FAILED", (err as Error).message, { cause: err });
    await prisma.publication.update({ where: { id: publication.id }, data: { status: e.retryable ? "RUNNING" : "FAILED", lastError: e.message.slice(0, 1000), errorCode: e.code } });
    if (e.code === "SOCIAL_TOKEN_EXPIRED") await markExpired(publication.connection, e.message);
    log.warn("publish.attempt.failed", { contentItemId: item.id, attempt, code: e.code, error: e.message });
    throw e;
  }
}

/** Called once retries are exhausted. */
export async function onPublishFailed(p: { businessId: string; contentItemId: string; publicationId: string }, err: AppError) {
  await prisma.publication.update({ where: { id: p.publicationId }, data: { status: "FAILED", lastError: err.message.slice(0, 1000), errorCode: err.code } }).catch(() => undefined);
  const item = await prisma.contentItem.findUnique({ where: { id: p.contentItemId } });
  await prisma.contentItem.updateMany({ where: { id: p.contentItemId, status: "PUBLISHING" }, data: { status: "FAILED", lastError: err.userMessageKey } });
  await notify({ businessId: p.businessId, type: "PUBLISH_FAILED", audience: "owners", link: `/app/content/${p.contentItemId}`, vars: { title: item?.title ?? "", reason: err.code === "SOCIAL_TOKEN_EXPIRED" ? "Instagram connection expired" : "Instagram error" } });
  await alertAdmins("Publish failed after retries", `Business ${p.businessId}, content ${p.contentItemId}: ${err.code} ${err.message}`.slice(0, 500));
}
