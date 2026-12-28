import type { AppError, JobName, JobPayloads, Logger } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { assistantReply } from "../agents/assistant";
import { runBrandAutofill } from "../agents/autofill";
import { ensureCreativePlaybook, runCreativeDirector } from "../agents/creative-director";
import { runInstagramAudit } from "../agents/instagram-audit";
import { runBusinessResearch, runCalendarGeneration, runCompetitorResearch, planUpcomingGreetings, runFirstPlan, runMonthlyStrategy } from "../agents/planning";
import { createAgentRun } from "../agents/run";
import { collectAll, fetchAccountMetrics, fetchContentMetrics, generateMonthlyReport, learnInsights } from "../analytics";
import { processRenewals, renewSubscription } from "../billing";
import { composeReelJob, generatePost, generateReel, onReelRenderFailed, pollReelRender, reviseItem } from "../content/production";
import { produceIdea, queueDueProduction } from "../content/just-in-time";
import { recoverStuckContent } from "../content/recover";
import { startGeneration } from "../content/workflow";
import { getEntitlements, limitOf } from "../entitlements";
import { alertAdmins, deliverNotification } from "../notifications";
import { dispatchDueContent, onPublishFailed, publishContent } from "../publishing";
import { refreshExpiringTokens } from "../social/connections";
import { monthKey, monthRange, nextMonthKey, prevMonthKey } from "../time";
import { sendApprovalRequest } from "../whatsapp";
import { dispatch } from "./dispatch";

export interface HandlerContext {
  log: Logger;
  attempt: number;
}

export type Handler<N extends JobName> = ((data: JobPayloads[N], ctx: HandlerContext) => Promise<unknown>) & {
  onFinalFailure?: (data: JobPayloads[N], err: AppError) => Promise<void>;
};

function h<N extends JobName>(fn: (data: JobPayloads[N], ctx: HandlerContext) => Promise<unknown>, onFinalFailure?: Handler<N>["onFinalFailure"]): Handler<N> {
  return Object.assign(fn, { onFinalFailure });
}

/** Spread a month's generations over time so a single business never floods the AI queue. */
async function generateMonth(businessId: string, strategyId: string) {
  const strategy = await prisma.marketingStrategy.findUniqueOrThrow({ where: { id: strategyId } });
  const ent = await getEntitlements(businessId);
  const { start, end } = monthRange(strategy.month);
  const ideas = await prisma.contentItem.findMany({ where: { businessId, strategyId, status: "IDEA", scheduledAt: { gte: start, lt: end } }, orderBy: { scheduledAt: "asc" } });
  const budget = { POST: limitOf(ent, "posts_per_month"), CAROUSEL: limitOf(ent, "posts_per_month"), REEL: limitOf(ent, "reels_per_month"), STORY: limitOf(ent, "stories_per_month") };
  let i = 0;
  for (const item of ideas) {
    if ((budget[item.type] ?? 0) === 0) continue;
    const run = await createAgentRun(businessId, item.type === "REEL" ? "REEL_CREATOR" : "COPYWRITER", { contentItemId: item.id });
    await dispatch(item.type === "REEL" ? "reel.generate" : "content.generatePost", { businessId, contentItemId: item.id, agentRunId: run.id }, { delayMs: i * 20_000 });
    i++;
  }
  return { queued: i };
}

export const handlers: { [N in JobName]: Handler<N> } = {
  // ── AI planning ──
  "business.research": h(async (d) => runBusinessResearch(d.businessId, d.agentRunId)),
  "strategy.monthly": h(async (d) => {
    const strategy = await runMonthlyStrategy(d.businessId, d.month, d.agentRunId);
    const run = await createAgentRun(d.businessId, "CONTENT_CALENDAR", { strategyId: strategy.id });
    await dispatch("calendar.generate", { businessId: d.businessId, strategyId: strategy.id, agentRunId: run.id });
    return { strategyId: strategy.id };
  }),
  "calendar.generate": h(async (d) => {
    const res = await runCalendarGeneration(d.businessId, d.strategyId, d.agentRunId);
    const business = await prisma.business.findUnique({ where: { id: d.businessId } });
    // The calendar is a plan of dated ideas. Nothing is produced in bulk: each idea is produced shortly
    // before its date (see content/just-in-time), so ideas due in the next days start right away.
    if (business?.autoGenerateMonthly && res.created > 0) await queueDueProduction();
    return res;
  }),
  "content.generateMonth": h(async (d) => generateMonth(d.businessId, d.strategyId)),
  "instagram.audit": h(async (d) => runInstagramAudit(d.businessId, d.agentRunId)),
  "competitor.research": h(async (d) => runCompetitorResearch(d.businessId, d.agentRunId)),
  "creative.playbook": h(async (d) => runCreativeDirector(d.businessId, d.agentRunId)),
  "brand.autofill": h(async (d) => {
    await runBrandAutofill(d.businessId, d.agentRunId, { replace: d.replace });
    // A fresh Brand Brain → the Creative Director re-reads it (specialties, pillars, grid look).
    await ensureCreativePlaybook(d.businessId, { force: true });
  }),
  "onboarding.firstPlan": h(async (d) => {
    const plan = await runFirstPlan(d.businessId, d.agentRunId);
    // With a plan in place, kick off this month's strategy + calendar right away.
    const business = await prisma.business.findUniqueOrThrow({ where: { id: d.businessId } });
    const ent = await getEntitlements(d.businessId);
    if (ent.status !== "none") {
      // Strategy runs competitor research itself (Growth+) and reads the Instagram audit when connected.
      const run = await createAgentRun(d.businessId, "MARKETING_STRATEGIST", { month: monthKey(new Date(), business.timezone) });
      await dispatch("strategy.monthly", { businessId: d.businessId, month: monthKey(new Date(), business.timezone), agentRunId: run.id });
    }
    return { ideas: plan.ideas.length };
  }),

  // ── Content ──
  "content.generatePost": h(async (d) => generatePost(d.businessId, d.contentItemId, d.agentRunId)),
  "content.produce": h(async (d) => produceIdea(d.businessId, d.contentItemId)),
  "content.revise": h(async (d) => reviseItem(d)),
  "image.generate": h(async (d) => {
    await startGeneration(d.businessId, d.contentItemId, "POST");
  }),
  "reel.generate": h(async (d) => generateReel(d.businessId, d.contentItemId, d.agentRunId)),
  "reel.render": h(async (d) => pollReelRender(d), async (d, err) => onReelRenderFailed(d.contentItemId, err)),
  "reel.compose": h(async (d) => composeReelJob(d), async (d, err) => onReelRenderFailed(d.contentItemId, err)),
  "assistant.reply": h(async (d) => assistantReply(d.businessId, d.threadId)),
  "report.monthly": h(async (d) => generateMonthlyReport(d.businessId, d.month)),

  // ── Publishing ──
  "publish.content": h(async (d, ctx) => publishContent(d, ctx.attempt), async (d, err) => onPublishFailed(d, err)),

  // ── Analytics ──
  "analytics.fetchContent": h(async (d) => fetchContentMetrics(d.businessId, d.contentItemId)),
  "analytics.fetchAccount": h(async (d) => fetchAccountMetrics(d.businessId, d.connectionId)),
  "analytics.learn": h(async (d) => learnInsights(d.businessId)),

  // ── Notifications ──
  "notify.deliver": h(async (d) => {
    if (d.notificationId.startsWith("wa-approval:")) return sendApprovalRequest(d.notificationId.slice("wa-approval:".length));
    return deliverNotification(d.notificationId, d.channel);
  }),

  // ── Billing ──
  "billing.renew": h(async (d) => renewSubscription(d.subscriptionId), async (d, err) => {
    await alertAdmins("Subscription renewal job failed", `${d.subscriptionId}: ${err.message}`);
  }),

  // ── Scheduler (cron) ──
  "cron.dispatchScheduled": h(async () => dispatchDueContent()),
  "cron.refreshSocialTokens": h(async () => refreshExpiringTokens()),
  "cron.renewSubscriptions": h(async () => processRenewals()),
  "cron.collectAnalytics": h(async () => collectAll()),
  "cron.produceDue": h(async () => queueDueProduction()),
  "cron.recoverStuck": h(async () => recoverStuckContent()),
  "cron.monthlyCycle": h(async (_d, ctx) => {
    const businesses = await prisma.business.findMany({
      where: { deletedAt: null, suspendedAt: null, subscriptions: { some: { status: { in: ["ACTIVE", "TRIALING"] } } } },
      select: { id: true, timezone: true, autoNextMonthPlan: true, autoGenerateMonthly: true, autoAnalyze: true },
    });
    let planned = 0;
    let reports = 0;
    for (const b of businesses) {
      // Holiday greetings for the coming days (produced just-in-time like any planned idea).
      if (b.autoGenerateMonthly) await planUpcomingGreetings(b.id).catch((e) => ctx.log.warn("greetings.failed", { businessId: b.id, error: (e as Error).message }));
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: b.timezone, day: "2-digit" }).format(new Date());
      const thisMonth = monthKey(new Date(), b.timezone);
      if (today === "25" && b.autoNextMonthPlan) {
        const next = nextMonthKey(thisMonth);
        const exists = await prisma.marketingStrategy.findFirst({ where: { businessId: b.id, month: next, isActive: true } });
        if (!exists) {
          const run = await createAgentRun(b.id, "MARKETING_STRATEGIST", { month: next });
          await dispatch("strategy.monthly", { businessId: b.id, month: next, agentRunId: run.id }, { jobId: `strategy:${b.id}:${next}` });
          planned++;
        }
      }
      if (today === "01" && b.autoAnalyze) {
        const prev = prevMonthKey(thisMonth);
        const exists = await prisma.monthlyReport.findUnique({ where: { businessId_month: { businessId: b.id, month: prev } } });
        if (!exists) {
          await dispatch("report.monthly", { businessId: b.id, month: prev }, { jobId: `report:${b.id}:${prev}` });
          reports++;
        }
      }
    }
    return { planned, reports };
  }),
};
