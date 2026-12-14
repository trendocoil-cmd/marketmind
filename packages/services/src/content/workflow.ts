import { AppError, type ContentStatus } from "@marketmind/core";
import { prisma, type ContentGoal, type ContentType, type MessageChannel, type TeamRole } from "@marketmind/db";
import { assertBrandReady, loadBrandBrain } from "../agents/brand";
import { createAgentRun } from "../agents/run";
import { audit } from "../audit";
import { assertCanCreate } from "../entitlements";
import { dispatch } from "../jobs/dispatch";
import { notify } from "../notifications";
import { assertCan } from "../permissions";
import { zonedDate } from "../time";
import { setStatus } from "./production";

/**
 * Approval workflow + content operations. Nothing reaches the publishing queue without an APPROVED
 * decision recorded here (the state machine enforces it: WAITING_APPROVAL → APPROVED → SCHEDULED → PUBLISHING).
 */

export interface Actor {
  userId: string;
  role: TeamRole;
  businessId: string;
  channel?: MessageChannel;
  ip?: string | null;
}

const KIND = {
  POST: { he: "פוסט", en: "post", ar: "منشور" },
  CAROUSEL: { he: "קרוסלה", en: "carousel", ar: "كاروسيل" },
  REEL: { he: "Reel", en: "Reel", ar: "ريل" },
  STORY: { he: "סטורי", en: "story", ar: "ستوري" },
} as const;

async function loadItem(businessId: string, id: string) {
  const item = await prisma.contentItem.findFirst({ where: { id, businessId }, include: { business: true } });
  if (!item) throw new AppError("NOT_FOUND", "Content not found");
  return item;
}

export function formatWhen(d: Date | null, tz: string, locale: "he" | "en" | "ar" = "he") {
  if (!d) return "—";
  return new Intl.DateTimeFormat(locale === "he" ? "he-IL" : locale === "ar" ? "ar-u-nu-latn" : "en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(d);
}

/** Next sensible publishing slot: tomorrow at the business's default time. */
export function nextSlot(business: { timezone: string; defaultPostTime: string }, after = new Date()): Date {
  const d = new Date(after.getTime() + 86400_000);
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: business.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return zonedDate(ymd, business.defaultPostTime, business.timezone);
}

export async function submitForApproval(contentItemId: string, opts: { fromStatus: ContentStatus; previousApprovalId?: string }) {
  const item = await prisma.contentItem.findUniqueOrThrow({ where: { id: contentItemId }, include: { business: true } });
  if (!item.currentVersionId) throw new AppError("CONFLICT", "No version to approve");
  await setStatus(item, "WAITING_APPROVAL");
  const approval = await prisma.approval.create({ data: { contentItemId, versionId: item.currentVersionId, decision: "PENDING" } });
  // Carry the change-request conversation over to the new round so the chat reads continuously.
  if (opts.previousApprovalId) {
    const msgs = await prisma.approvalMessage.findMany({ where: { approvalId: opts.previousApprovalId }, orderBy: { createdAt: "asc" } });
    if (msgs.length) await prisma.approvalMessage.createMany({ data: msgs.map((m) => ({ approvalId: approval.id, author: m.author, authorId: m.authorId, channel: m.channel, body: m.body, meta: m.meta ?? undefined, createdAt: m.createdAt })) });
  }

  // Optional auto-approval: only when the owner explicitly chose it AND the AI rates the piece as on-brand.
  if (item.business.approvalMode === "AUTO_PUBLISH_APPROVED_TEMPLATES" && item.origin === "AI" && (item.scoreBrandMatch ?? 0) >= 85 && !opts.previousApprovalId) {
    await decideApproval(item.id, approval.id, "APPROVED", null, "IN_APP", "Auto-approved (owner setting)");
    return;
  }

  if (item.business.autoNotifyApproval) {
    await notify({
      businessId: item.businessId,
      type: "CONTENT_READY",
      audience: "approvers",
      link: `/app/content/${item.id}`,
      vars: { title: item.title ?? "" },
      localizedVars: { he: { kind: KIND[item.type].he }, en: { kind: KIND[item.type].en }, ar: { kind: KIND[item.type].ar } },
      data: { contentItemId: item.id },
    });
  }
  if (item.business.whatsappApprovals) {
    await dispatch("notify.deliver", { notificationId: `wa-approval:${approval.id}`, channel: "WHATSAPP" }).catch(() => undefined);
  }
}

async function decideApproval(contentItemId: string, approvalId: string, decision: "APPROVED" | "CHANGES_REQUESTED" | "REJECTED", userId: string | null, channel: MessageChannel, note?: string, scheduledAt?: Date) {
  const item = await prisma.contentItem.findUniqueOrThrow({ where: { id: contentItemId }, include: { business: true } });
  await prisma.approval.update({ where: { id: approvalId }, data: { decision, decidedById: userId, decidedAt: new Date(), channel, note } });
  if (decision === "APPROVED") {
    await setStatus(item, "APPROVED");
    let when = scheduledAt ?? item.scheduledAt;
    if (!when || when.getTime() < Date.now() + 60_000) when = scheduledAt && scheduledAt.getTime() <= Date.now() + 60_000 ? new Date(Date.now() + 60_000) : nextSlot(item.business);
    if (item.business.autoSchedule || scheduledAt) {
      await setStatus({ id: item.id, status: "APPROVED" }, "SCHEDULED", { scheduledAt: when });
      await notify({ businessId: item.businessId, type: "CONTENT_SCHEDULED", audience: "owners", link: `/app/calendar`, vars: { title: item.title ?? "", when: formatWhen(when, item.business.timezone) } });
    }
  } else if (decision === "CHANGES_REQUESTED") {
    await setStatus(item, "CHANGES_REQUESTED");
  } else {
    await setStatus(item, "REJECTED");
  }
}

async function pendingApproval(contentItemId: string) {
  const a = await prisma.approval.findFirst({ where: { contentItemId, decision: "PENDING" }, orderBy: { createdAt: "desc" } });
  if (!a) throw new AppError("CONFLICT", "Nothing is waiting for approval", { userMessageKey: "errors.INVALID_STATUS" });
  return a;
}

export async function approveContent(actor: Actor, contentItemId: string, opts: { scheduledAt?: Date } = {}) {
  const item = await loadItem(actor.businessId, contentItemId);
  assertCan(actor.role, "content.approve", item.business);
  const approval = await pendingApproval(contentItemId);
  await decideApproval(contentItemId, approval.id, "APPROVED", actor.userId, actor.channel ?? "IN_APP", undefined, opts.scheduledAt);
  await audit({ action: "content.approved", actorId: actor.userId, businessId: actor.businessId, targetType: "ContentItem", targetId: contentItemId, metadata: { channel: actor.channel ?? "IN_APP", versionId: approval.versionId }, ipAddress: actor.ip });
}

export async function requestChanges(actor: Actor, contentItemId: string, message: string, opts: { regenerateVisual?: boolean } = {}) {
  const item = await loadItem(actor.businessId, contentItemId);
  assertCan(actor.role, "content.edit", item.business);
  const text = message.trim().slice(0, 2000);
  if (!text) throw new AppError("VALIDATION", "Empty change request");
  const approval = await pendingApproval(contentItemId);
  await prisma.approvalMessage.create({ data: { approvalId: approval.id, author: "USER", authorId: actor.userId, channel: actor.channel ?? "IN_APP", body: text } });
  await decideApproval(contentItemId, approval.id, "CHANGES_REQUESTED", actor.userId, actor.channel ?? "IN_APP", text);
  await dispatch("content.revise", { businessId: actor.businessId, contentItemId, approvalId: approval.id, request: text, userId: actor.userId, regenerateVisual: opts.regenerateVisual });
  await audit({ action: "content.changes_requested", actorId: actor.userId, businessId: actor.businessId, targetType: "ContentItem", targetId: contentItemId, metadata: { channel: actor.channel ?? "IN_APP" } });
}

export async function rejectContent(actor: Actor, contentItemId: string, note?: string) {
  const item = await loadItem(actor.businessId, contentItemId);
  assertCan(actor.role, "content.approve", item.business);
  const approval = await pendingApproval(contentItemId);
  await decideApproval(contentItemId, approval.id, "REJECTED", actor.userId, actor.channel ?? "IN_APP", note);
  await audit({ action: "content.rejected", actorId: actor.userId, businessId: actor.businessId, targetType: "ContentItem", targetId: contentItemId });
}

/** One-click improvements: Regenerate / Shorter / Longer / More professional / Funnier / Luxury / New visual. */
export async function quickTweak(actor: Actor, contentItemId: string, instruction: string, regenerateVisual = false) {
  const item = await loadItem(actor.businessId, contentItemId);
  assertCan(actor.role, "content.edit", item.business);
  const allowed: ContentStatus[] = ["WAITING_APPROVAL", "DRAFT", "CHANGES_REQUESTED", "REJECTED", "FAILED"];
  if (!allowed.includes(item.status as ContentStatus)) throw new AppError("CONFLICT", "Cannot tweak in this status", { userMessageKey: "errors.INVALID_STATUS" });
  let approvalId: string | undefined;
  if (item.status === "WAITING_APPROVAL") {
    const a = await pendingApproval(contentItemId);
    approvalId = a.id;
    await prisma.approvalMessage.create({ data: { approvalId: a.id, author: "USER", authorId: actor.userId, body: instruction } });
    await decideApproval(contentItemId, a.id, "CHANGES_REQUESTED", actor.userId, "IN_APP", instruction);
  } else if (item.status === "REJECTED" || item.status === "FAILED") {
    await setStatus(item, "DRAFT");
  }
  await dispatch("content.revise", { businessId: actor.businessId, contentItemId, approvalId, request: instruction, userId: actor.userId, regenerateVisual });
}

export interface ManualEdit {
  hook?: string;
  headline?: string;
  caption?: string;
  cta?: string;
  hashtags?: string[];
  mediaIds?: string[];
}

/** Manual edit by a team member → new version (createdBy USER), back to approval if it was already decided. */
export async function editContent(actor: Actor, contentItemId: string, edit: ManualEdit) {
  const item = await loadItem(actor.businessId, contentItemId);
  assertCan(actor.role, "content.edit", item.business);
  if (["PUBLISHING", "PUBLISHED", "GENERATING"].includes(item.status)) throw new AppError("CONFLICT", "Cannot edit now", { userMessageKey: "errors.INVALID_STATUS" });
  const current = await prisma.contentVersion.findFirst({ where: { contentItemId }, orderBy: { number: "desc" }, include: { media: true } });
  if (edit.mediaIds?.length) {
    const owned = await prisma.mediaFile.count({ where: { id: { in: edit.mediaIds }, businessId: actor.businessId, deletedAt: null } });
    if (owned !== edit.mediaIds.length) throw new AppError("FORBIDDEN", "Media does not belong to this business");
  }
  const version = await prisma.contentVersion.create({
    data: {
      contentItemId, number: (current?.number ?? 0) + 1,
      hook: edit.hook ?? current?.hook, headline: edit.headline ?? current?.headline, caption: edit.caption ?? current?.caption, cta: edit.cta ?? current?.cta,
      hashtags: edit.hashtags ?? current?.hashtags ?? [], textOverlay: current?.textOverlay, visualPrompt: current?.visualPrompt, script: current?.script ?? undefined,
      createdBy: "USER", createdById: actor.userId, changeSummary: "Manual edit",
      media: { create: edit.mediaIds ? edit.mediaIds.map((mediaId, i) => ({ mediaId, role: i === 0 ? "main" : "slide", position: i })) : (current?.media ?? []).map((m) => ({ mediaId: m.mediaId, role: m.role, position: m.position })) },
    },
  });
  await prisma.contentItem.update({ where: { id: contentItemId }, data: { currentVersionId: version.id } });
  // Any edit after approval needs a fresh approval.
  if (item.status === "WAITING_APPROVAL") {
    await prisma.approval.updateMany({ where: { contentItemId, decision: "PENDING" }, data: { decision: "CHANGES_REQUESTED", decidedAt: new Date(), decidedById: actor.userId, note: "Superseded by manual edit" } });
    await prisma.contentItem.update({ where: { id: contentItemId }, data: { status: "DRAFT" } });
  } else if (["APPROVED", "SCHEDULED", "CHANGES_REQUESTED", "REJECTED", "FAILED", "IDEA"].includes(item.status)) {
    await prisma.contentItem.update({ where: { id: contentItemId }, data: { status: "DRAFT" } });
  }
  await submitForApproval(contentItemId, { fromStatus: "DRAFT" });
  await audit({ action: "content.edited", actorId: actor.userId, businessId: actor.businessId, targetType: "ContentItem", targetId: contentItemId, metadata: { versionId: version.id } });
  return version;
}

export interface CreateInput {
  type: ContentType;
  mode: "ai" | "manual";
  goal?: ContentGoal;
  topic?: string;
  instructions?: string;
  caption?: string;
  hashtags?: string[];
  mediaIds?: string[];
  scheduledAt?: Date;
  campaignId?: string;
  /** Reels: requested length in seconds (15 / 30 / 45 / 60). */
  reelSeconds?: number;
}

export async function createContent(actor: Actor, input: CreateInput) {
  assertCan(actor.role, "content.create");
  const business = await prisma.business.findUniqueOrThrow({ where: { id: actor.businessId } });
  await assertCanCreate(actor.businessId, input.type === "CAROUSEL" ? "CAROUSEL" : input.type === "REEL" ? "REEL" : input.type === "STORY" ? "STORY" : "POST");
  if (input.mediaIds?.length) {
    const owned = await prisma.mediaFile.count({ where: { id: { in: input.mediaIds }, businessId: actor.businessId, deletedAt: null } });
    if (owned !== input.mediaIds.length) throw new AppError("FORBIDDEN", "Media does not belong to this business");
  }
  if (input.campaignId) await prisma.campaign.findFirstOrThrow({ where: { id: input.campaignId, businessId: actor.businessId } });
  const media = (input.mediaIds ?? []).map((mediaId, i) => ({ mediaId, role: i === 0 ? "main" : "slide", position: i }));

  if (input.mode === "manual") {
    const item = await prisma.contentItem.create({
      data: {
        businessId: actor.businessId, type: input.type, status: "DRAFT", origin: "MANUAL", goal: input.goal, title: (input.topic || input.caption?.split("\n")[0] || "").slice(0, 140) || null,
        topic: input.topic, scheduledAt: input.scheduledAt, campaignId: input.campaignId, createdById: actor.userId,
        versions: { create: { number: 1, caption: input.caption, hashtags: (input.hashtags ?? []).map((h) => h.replace(/^#/, "")), createdBy: "USER", createdById: actor.userId, media: { create: media } } },
      },
      include: { versions: true },
    });
    await prisma.contentItem.update({ where: { id: item.id }, data: { currentVersionId: item.versions[0]!.id } });
    if (input.type === "REEL") await prisma.reel.create({ data: { contentItemId: item.id, renderStatus: "SUCCEEDED" } });
    else if (input.type === "STORY") await prisma.story.create({ data: { contentItemId: item.id } });
    else await prisma.post.create({ data: { contentItemId: item.id, isCarousel: input.type === "CAROUSEL" } });
    await submitForApproval(item.id, { fromStatus: "DRAFT" });
    await audit({ action: "content.created", actorId: actor.userId, businessId: actor.businessId, targetType: "ContentItem", targetId: item.id, metadata: { mode: "manual", type: input.type } });
    return { contentItemId: item.id, agentRunId: null };
  }

  // Refuse up front (with a clear message) rather than create an item that fails in the worker.
  assertBrandReady(await loadBrandBrain(actor.businessId));
  const item = await prisma.contentItem.create({
    data: {
      businessId: actor.businessId, type: input.type, status: "IDEA", origin: "AI", goal: input.goal ?? "OTHER", topic: input.topic, title: input.topic?.slice(0, 140),
      scheduledAt: input.scheduledAt, campaignId: input.campaignId, createdById: actor.userId,
      versions: { create: { number: 0, caption: input.instructions, createdBy: "USER", createdById: actor.userId, changeSummary: "Brief", media: { create: media } } },
      ...(input.type === "REEL" ? { reel: { create: { durationSec: Math.min(60, Math.max(15, input.reelSeconds ?? 30)), renderStatus: "QUEUED" } } } : {}),
    },
  });
  const agentRunId = await startGeneration(business.id, item.id, input.type);
  await audit({ action: "content.created", actorId: actor.userId, businessId: actor.businessId, targetType: "ContentItem", targetId: item.id, metadata: { mode: "ai", type: input.type } });
  return { contentItemId: item.id, agentRunId };
}

export async function startGeneration(businessId: string, contentItemId: string, type: ContentType): Promise<string> {
  const run = await createAgentRun(businessId, type === "REEL" ? "REEL_CREATOR" : "COPYWRITER", { contentItemId });
  const sub = await prisma.subscription.findFirst({ where: { businessId, status: { in: ["ACTIVE", "TRIALING"] } }, include: { plan: { include: { limits: { where: { key: "feature.priority_generation" } } } } } });
  const priority = (sub?.plan.limits[0]?.value ?? 0) > 0 ? 1 : 5;
  if (type === "REEL") await dispatch("reel.generate", { businessId, contentItemId, agentRunId: run.id }, { priority });
  else await dispatch("content.generatePost", { businessId, contentItemId, agentRunId: run.id }, { priority });
  return run.id;
}

/** Turn an IDEA (or a failed item) into real content. */
export async function generateFromIdea(actor: Actor, contentItemId: string) {
  const item = await loadItem(actor.businessId, contentItemId);
  assertCan(actor.role, "content.create");
  if (!["IDEA", "FAILED", "DRAFT", "REJECTED"].includes(item.status)) throw new AppError("CONFLICT", "Already generated", { userMessageKey: "errors.INVALID_STATUS" });
  if (item.status === "REJECTED") await setStatus(item, "DRAFT");
  return startGeneration(actor.businessId, contentItemId, item.type);
}

export async function rescheduleContent(actor: Actor, contentItemId: string, when: Date) {
  const item = await loadItem(actor.businessId, contentItemId);
  assertCan(actor.role, "content.edit", item.business);
  if (["PUBLISHING", "PUBLISHED"].includes(item.status)) throw new AppError("CONFLICT", "Already published", { userMessageKey: "errors.INVALID_STATUS" });
  if (when.getTime() < Date.now() - 60_000) throw new AppError("VALIDATION", "Date is in the past");
  await prisma.contentItem.update({ where: { id: contentItemId }, data: { scheduledAt: when } });
  await audit({ action: "content.rescheduled", actorId: actor.userId, businessId: actor.businessId, targetType: "ContentItem", targetId: contentItemId, metadata: { when: when.toISOString() } });
}

export async function archiveContent(actor: Actor, contentItemId: string) {
  const item = await loadItem(actor.businessId, contentItemId);
  assertCan(actor.role, "content.delete", item.business);
  if (item.status === "PUBLISHING") throw new AppError("CONFLICT", "Publishing in progress", { userMessageKey: "errors.INVALID_STATUS" });
  await prisma.contentItem.update({ where: { id: contentItemId }, data: { status: "ARCHIVED", archivedAt: new Date() } });
  await audit({ action: "content.archived", actorId: actor.userId, businessId: actor.businessId, targetType: "ContentItem", targetId: contentItemId });
}
