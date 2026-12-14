import { AppError, createLogger } from "@marketmind/core";
import { prisma, type ContentItem, type ContentType } from "@marketmind/db";
import { z } from "zod";
import { generateJson } from "../ai/runtime";
import { agentSystemPrompt, loadBrandBrain } from "../agents/brand";
import { createAgentRun } from "../agents/run";
import { assertCanCreate } from "../entitlements";
import { dispatch } from "../jobs/dispatch";
import { generatePost, generateReel, setStatus } from "./production";

const log = createLogger("jit");

/**
 * Just-in-time production. The monthly calendar is a *plan* (dated ideas), not a stack of finished posts.
 * Each idea is produced shortly before it's due, so it benefits from everything learned meanwhile:
 *   1. the hourly cron picks ideas whose publish time is inside their lead window,
 *   2. the strategist re-checks the idea against data that arrived since it was planned
 *      (new performance insights, metrics of recently published content) and adjusts topic/hook/angle,
 *   3. the copywriter / Reel creator produces it, then it goes to approval as usual.
 * Lead windows leave room for owner approval; Reels get longer because rendering takes time.
 */
export const LEAD_HOURS: Record<ContentType, number> = { POST: 48, CAROUSEL: 48, STORY: 24, REEL: 72 };
const MAX_LEAD_MS = Math.max(...Object.values(LEAD_HOURS)) * 3600_000;

/** Cron: queue production for every planned idea that has entered its lead window. */
export async function queueDueProduction(now = new Date(), opts: { businessId?: string } = {}) {
  const ideas = await prisma.contentItem.findMany({
    where: {
      ...(opts.businessId ? { businessId: opts.businessId } : {}),
      status: "IDEA",
      scheduledAt: { gt: now, lte: new Date(now.getTime() + MAX_LEAD_MS) },
      business: { deletedAt: null, suspendedAt: null, autoGenerateMonthly: true, subscriptions: { some: { status: { in: ["ACTIVE", "TRIALING"] } } } },
    },
    select: { id: true, businessId: true, type: true, scheduledAt: true },
    orderBy: { scheduledAt: "asc" },
    take: 500,
  });
  let queued = 0;
  for (const it of ideas) {
    if (it.scheduledAt!.getTime() - now.getTime() > LEAD_HOURS[it.type] * 3600_000) continue;
    await dispatch("content.produce", { businessId: it.businessId, contentItemId: it.id }, { jobId: `produce-${it.id}`, delayMs: queued * 15_000 });
    queued++;
  }
  return { queued };
}

const ReviewSchema = z.object({
  decision: z.enum(["keep", "adjust"]),
  topic: z.string().describe("The (possibly improved) topic; same as before when keeping"),
  hook: z.string().describe("Scroll-stopping first line"),
  angle: z.string().describe("Caption idea / angle in one or two sentences"),
  reason: z.string().describe("Why, citing the data; one sentence for the owner"),
});

/** What arrived since this idea was planned: new insights and metrics of content published after it. */
async function freshSignals(item: ContentItem) {
  const [insights, published] = await Promise.all([
    prisma.performanceInsight.findMany({ where: { businessId: item.businessId, isActive: true, isDismissed: false, createdAt: { gt: item.createdAt } }, orderBy: { confidence: "desc" }, take: 8, select: { scope: true, title: true, detail: true } }),
    prisma.contentItem.findMany({
      where: { businessId: item.businessId, status: "PUBLISHED", metrics: { some: { capturedAt: { gt: item.createdAt } } } },
      orderBy: { publishedAt: "desc" }, take: 12,
      select: { type: true, topic: true, goal: true, metrics: { orderBy: { capturedAt: "desc" }, take: 1, select: { reach: true, views: true, saves: true, shares: true, comments: true, engagementRate: true } } },
    }),
  ]);
  return { insights, published: published.map((p) => ({ type: p.type, topic: p.topic, goal: p.goal, ...p.metrics[0] })) };
}

/** Re-check a planned idea against new data before spending on production. Never blocks production. */
async function reviewIdea(item: ContentItem): Promise<string | null> {
  const signals = await freshSignals(item);
  if (!signals.insights.length && !signals.published.length) return null; // nothing new: the plan is still current
  const brain = await loadBrandBrain(item.businessId);
  const seed = await prisma.contentVersion.findFirst({ where: { contentItemId: item.id }, orderBy: { number: "desc" } });
  const upcoming = await prisma.contentItem.findMany({
    where: { businessId: item.businessId, id: { not: item.id }, scheduledAt: { gte: new Date(Date.now() - 14 * 86400_000), lte: new Date(Date.now() + 14 * 86400_000) } },
    select: { topic: true }, take: 30,
  });
  try {
    const { data } = await generateJson(
      { businessId: item.businessId, agent: "MARKETING_STRATEGIST", operation: "content.review" },
      {
        system: agentSystemPrompt("Marketing Strategist", brain),
        prompt: `A ${item.type} planned earlier is about to be produced for ${item.scheduledAt?.toISOString().slice(0, 16)}.
Planned: topic "${item.topic ?? ""}", goal ${item.goal ?? "n/a"}, pillar ${item.pillar ?? "n/a"}, hook "${seed?.hook ?? ""}", angle "${seed?.caption ?? ""}".
New data since it was planned:
- insights: ${JSON.stringify(signals.insights)}
- recently published content and its latest metrics: ${JSON.stringify(signals.published)}
Other posts around these dates (avoid repeating them): ${upcoming.map((u) => u.topic).filter(Boolean).join(" | ") || "n/a"}
Decide whether the plan still fits. Keep it unless the data gives a real reason to improve it (what worked, what didn't, a better hook or angle). Keep the same goal and format. Write topic, hook and angle in the content language.`,
        schema: ReviewSchema,
        schemaName: "idea_review",
        maxTokens: 4000,
        effort: "low",
        timeoutMs: 90_000,
      },
      () => ({ decision: "keep" as const, topic: item.topic ?? "", hook: seed?.hook ?? "", angle: seed?.caption ?? "", reason: "" }),
    );
    if (data.decision !== "adjust" || !data.topic.trim()) return null;
    await prisma.contentItem.update({ where: { id: item.id }, data: { topic: data.topic.trim(), title: data.topic.trim().slice(0, 140) } });
    if (seed) await prisma.contentVersion.update({ where: { id: seed.id }, data: { hook: data.hook.trim() || seed.hook, caption: data.angle.trim() || seed.caption, changeSummary: `AI review: ${data.reason}`.slice(0, 500) } });
    return data.reason;
  } catch (err) {
    log.warn("jit.review_failed", { contentItemId: item.id, reason: (err as Error).message.slice(0, 160) });
    return null;
  }
}

/** Job: review → produce one planned idea. Idempotent: only an IDEA is picked up, and only once. */
export async function produceIdea(businessId: string, contentItemId: string) {
  const item = await prisma.contentItem.findFirst({ where: { id: contentItemId, businessId } });
  // RESEARCHING for >10 min means an earlier attempt died mid-way (worker restart): pick it up again.
  const stuck = item?.status === "RESEARCHING" && Date.now() - item.updatedAt.getTime() > 10 * 60_000;
  if (!item || (item.status !== "IDEA" && !stuck)) return { skipped: true as const };
  try {
    await assertCanCreate(businessId, item.type === "REEL" ? "REEL" : item.type === "STORY" ? "STORY" : "POST");
  } catch (err) {
    if (err instanceof AppError && (err.code === "PLAN_LIMIT_REACHED" || err.code === "SUBSCRIPTION_INACTIVE")) {
      log.info("jit.skipped_limit", { businessId, contentItemId, code: err.code });
      return { skipped: true as const, reason: err.code };
    }
    throw err;
  }
  if (item.status === "IDEA") await setStatus(item, "RESEARCHING"); // claims the item: a second job finds it no longer IDEA
  const adjusted = await reviewIdea(item);
  const run = await createAgentRun(businessId, item.type === "REEL" ? "REEL_CREATOR" : "COPYWRITER", { contentItemId, adjusted });
  if (item.type === "REEL") await generateReel(businessId, contentItemId, run.id);
  else await generatePost(businessId, contentItemId, run.id);
  return { produced: true as const, adjusted };
}
