"use server";

import { AppError } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { assistantReply } from "@marketmind/services/agents/assistant";
import { createCampaign, generateMonthlyPlanNow } from "@marketmind/services/business";
import {
  approveContent, archiveContent, createContent, editContent, generateFromIdea, quickTweak, rejectContent, requestChanges, rescheduleContent,
} from "@marketmind/services/content/workflow";
import { quickTweakInstruction } from "@marketmind/services/agents/creative";
import { publishNow } from "@marketmind/services/publishing";
import { rateLimit } from "@marketmind/services/rate-limit";
import { zonedDate } from "@marketmind/services/time";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { action } from "@/lib/action";
import { businessCtx } from "@/lib/session";

const id = z.string().min(1).max(40);
const TYPES = ["POST", "CAROUSEL", "REEL", "STORY"] as const;
const GOALS = ["PROMOTE_PRODUCT", "EDUCATIONAL", "OFFER", "BRAND_AWARENESS", "EVENT", "TESTIMONIAL", "BEHIND_THE_SCENES", "ENGAGEMENT", "OTHER"] as const;

function refresh(contentId?: string) {
  revalidatePath("/app", "layout");
  if (contentId) revalidatePath(`/app/content/${contentId}`);
}

export const planMonthAction = action(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }), async ({ month }) => {
  const ctx = await businessCtx("content.create");
  await rateLimit("aiGenerate", ctx.business.id);
  return generateMonthlyPlanNow(ctx.business.id, month);
});

export const createContentAction = action(
  z.object({
    type: z.enum(TYPES),
    mode: z.enum(["ai", "manual"]),
    goal: z.enum(GOALS).optional(),
    topic: z.string().trim().max(300).optional(),
    instructions: z.string().trim().max(2000).optional(),
    caption: z.string().trim().max(2200).optional(),
    hashtags: z.string().max(1000).optional(),
    mediaIds: z.array(id).max(10).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    campaignId: id.optional(),
    reelSeconds: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]).optional(),
  }),
  async (d) => {
    const ctx = await businessCtx("content.create");
    if (d.mode === "ai") await rateLimit("aiGenerate", ctx.business.id);
    if (d.mode === "manual" && !d.caption && !d.mediaIds?.length) throw new AppError("VALIDATION", "Empty content");
    const scheduledAt = d.date ? zonedDate(d.date, d.time ?? ctx.business.defaultPostTime, ctx.business.timezone) : undefined;
    const res = await createContent(ctx.actor, {
      type: d.type, mode: d.mode, goal: d.goal, topic: d.topic, instructions: d.instructions, caption: d.caption,
      hashtags: d.hashtags?.split(/[\s,]+/).map((h) => h.replace(/^#/, "")).filter(Boolean), mediaIds: d.mediaIds, scheduledAt, campaignId: d.campaignId, reelSeconds: d.reelSeconds,
    });
    refresh();
    return res;
  },
);

export const approveAction = action(z.object({ id, date: z.string().optional(), time: z.string().optional() }), async ({ id, date, time }) => {
  const ctx = await businessCtx("content.approve");
  const scheduledAt = date ? zonedDate(date, time ?? ctx.business.defaultPostTime, ctx.business.timezone) : undefined;
  await approveContent(ctx.actor, id, { scheduledAt });
  refresh(id);
});

export const requestChangesAction = action(z.object({ id, message: z.string().trim().min(1).max(2000), regenerateVisual: z.boolean().optional() }), async ({ id, message, regenerateVisual }) => {
  const ctx = await businessCtx("content.edit");
  await rateLimit("aiGenerate", ctx.business.id);
  await requestChanges(ctx.actor, id, message, { regenerateVisual });
  refresh(id);
});

export const rejectAction = action(z.object({ id, note: z.string().max(1000).optional() }), async ({ id, note }) => {
  const ctx = await businessCtx("content.approve");
  await rejectContent(ctx.actor, id, note);
  refresh(id);
});

export const tweakAction = action(
  z.object({ id, kind: z.enum(["shorter", "longer", "professional", "funny", "luxury", "regenerate", "new_visual", "change_style"]) }),
  async ({ id, kind }) => {
    const ctx = await businessCtx("content.edit");
    await rateLimit("aiGenerate", ctx.business.id);
    const instruction = quickTweakInstruction(kind)!;
    await quickTweak(ctx.actor, id, instruction, kind === "new_visual" || kind === "change_style");
    refresh(id);
  },
);

export const editAction = action(
  z.object({ id, hook: z.string().max(300).optional(), headline: z.string().max(300).optional(), caption: z.string().max(2200).optional(), cta: z.string().max(300).optional(), hashtags: z.string().max(1000).optional(), mediaIds: z.array(id).max(10).optional() }),
  async ({ id, hashtags, ...rest }) => {
    const ctx = await businessCtx("content.edit");
    await editContent(ctx.actor, id, { ...rest, hashtags: hashtags === undefined ? undefined : hashtags.split(/[\s,]+/).map((h) => h.replace(/^#/, "")).filter(Boolean) });
    refresh(id);
  },
);

export const generateIdeaAction = action(z.object({ id }), async ({ id }) => {
  const ctx = await businessCtx("content.create");
  await rateLimit("aiGenerate", ctx.business.id);
  const runId = await generateFromIdea(ctx.actor, id);
  refresh(id);
  return runId;
});

export const rescheduleAction = action(z.object({ id, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/).optional() }), async ({ id, date, time }) => {
  const ctx = await businessCtx("content.edit");
  const item = await prisma.contentItem.findFirst({ where: { id, businessId: ctx.business.id }, select: { scheduledAt: true } });
  const keep = item?.scheduledAt ? new Intl.DateTimeFormat("en-GB", { timeZone: ctx.business.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(item.scheduledAt) : ctx.business.defaultPostTime;
  await rescheduleContent(ctx.actor, id, zonedDate(date, time ?? keep, ctx.business.timezone));
  refresh(id);
});

export const archiveAction = action(z.object({ id }), async ({ id }) => {
  const ctx = await businessCtx("content.delete");
  await archiveContent(ctx.actor, id);
  refresh(id);
});

export const publishNowAction = action(z.object({ id }), async ({ id }) => {
  const ctx = await businessCtx("content.publish");
  await publishNow(ctx.actor, id);
  refresh(id);
});

export const createCampaignAction = action(
  z.object({
    name: z.string().trim().min(2).max(120),
    goal: z.string().trim().max(300).optional(),
    offer: z.string().trim().max(300).optional(),
    products: z.string().max(1000).optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    occasionKey: z.string().max(60).optional(),
    posts: z.coerce.number().int().min(0).max(30).default(3),
    reels: z.coerce.number().int().min(0).max(20).default(1),
    stories: z.coerce.number().int().min(0).max(30).default(0),
  }),
  async (d) => {
    const ctx = await businessCtx("campaign.manage");
    const tz = ctx.business.timezone;
    const c = await createCampaign(ctx.business.id, ctx.user.id, {
      ...d, products: d.products?.split(/[,\n]/).map((x) => x.trim()).filter(Boolean),
      startDate: zonedDate(d.startDate, "00:00", tz), endDate: zonedDate(d.endDate, "23:59", tz),
    });
    refresh();
    return c.id;
  },
);

export const sendAssistantMessage = action(z.object({ threadId: id.optional(), message: z.string().trim().min(1).max(4000) }), async ({ threadId, message }) => {
  const ctx = await businessCtx("content.view");
  await rateLimit("chat", ctx.user.id);
  let thread = threadId ? await prisma.chatThread.findFirst({ where: { id: threadId, businessId: ctx.business.id, userId: ctx.user.id } }) : null;
  if (!thread) thread = await prisma.chatThread.create({ data: { businessId: ctx.business.id, userId: ctx.user.id, title: message.slice(0, 80) } });
  await prisma.chatMessage.create({ data: { threadId: thread.id, author: "USER", body: message } });
  const reply = await assistantReply(ctx.business.id, thread.id);
  if (!reply) throw new AppError("AI_PROVIDER_ERROR", "No reply");
  await prisma.chatThread.update({ where: { id: thread.id }, data: { updatedAt: new Date() } });
  return { threadId: thread.id, reply: { id: reply.id, body: reply.body, meta: reply.meta } };
});

export const rerunResearchAction = action(z.object({}), async () => {
  const ctx = await businessCtx("brand.edit");
  await rateLimit("aiGenerate", ctx.business.id);
  const { createAgentRun } = await import("@marketmind/services/agents/run");
  const { dispatch } = await import("@marketmind/services/jobs/dispatch");
  const run = await createAgentRun(ctx.business.id, "BUSINESS_RESEARCH", { manual: true });
  await dispatch("business.research", { businessId: ctx.business.id, agentRunId: run.id });
  refresh();
  return run.id;
});

/** "Research competitors" (Growth+) and "Analyze my Instagram again" buttons on the AI team page. */
export const runInsightAgentAction = action(z.object({ kind: z.enum(["competitors", "instagram", "creative"]) }), async ({ kind }) => {
  const ctx = await businessCtx("brand.edit");
  await rateLimit("aiGenerate", ctx.business.id);
  const { createAgentRun } = await import("@marketmind/services/agents/run");
  const { dispatch } = await import("@marketmind/services/jobs/dispatch");
  if (kind === "competitors") {
    const { getEntitlements, featureEnabled } = await import("@marketmind/services/entitlements");
    if (!featureEnabled(await getEntitlements(ctx.business.id), "feature.competitor_research")) throw new AppError("PLAN_LIMIT_REACHED");
    const run = await createAgentRun(ctx.business.id, "COMPETITOR_RESEARCH", { manual: true });
    await dispatch("competitor.research", { businessId: ctx.business.id, agentRunId: run.id });
    refresh();
    return run.id;
  }
  if (kind === "creative") {
    const run = await createAgentRun(ctx.business.id, "BRAND_MANAGER", { kind: "creativePlaybook", manual: true });
    await dispatch("creative.playbook", { businessId: ctx.business.id, agentRunId: run.id });
    refresh();
    return run.id;
  }
  const run = await createAgentRun(ctx.business.id, "ANALYTICS", { kind: "instagramAudit", manual: true });
  await dispatch("instagram.audit", { businessId: ctx.business.id, agentRunId: run.id });
  refresh();
  return run.id;
});
