import type { Job } from "bullmq";
import type { AppError, JobName, JobPayloads, Logger } from "@marketmind/core";
import { AppError as AppErrorClass } from "@marketmind/core";

export interface HandlerContext {
  job: Job;
  log: Logger;
}

export type Handler<N extends JobName> = ((data: JobPayloads[N], ctx: HandlerContext) => Promise<unknown>) & {
  /** Called once when the job has exhausted its retries (or failed with a non-retryable error). */
  onFinalFailure?: (data: JobPayloads[N], err: AppError) => Promise<void>;
};

/**
 * Placeholder handler: the job contract and routing exist now; the real implementation
 * lands in its build stage (AI → stage 4, content → 5, publishing → 6, billing → 7, analytics → 8).
 */
function pending<N extends JobName>(name: N, stage: number): Handler<N> {
  return async (_data, { log }) => {
    log.warn("Handler not implemented yet", { name, stage });
    throw new AppErrorClass("INTERNAL", `Job "${name}" is not implemented yet (stage ${stage})`, { retryable: false });
  };
}

export const handlers: { [N in JobName]: Handler<N> } = {
  "business.research": pending("business.research", 4),
  "strategy.monthly": pending("strategy.monthly", 4),
  "calendar.generate": pending("calendar.generate", 4),
  "onboarding.firstPlan": pending("onboarding.firstPlan", 4),
  "content.generatePost": pending("content.generatePost", 5),
  "content.revise": pending("content.revise", 5),
  "image.generate": pending("image.generate", 5),
  "report.monthly": pending("report.monthly", 8),
  "assistant.reply": pending("assistant.reply", 4),
  "reel.generate": pending("reel.generate", 5),
  "reel.render": pending("reel.render", 5),
  "publish.content": pending("publish.content", 6),
  "analytics.fetchContent": pending("analytics.fetchContent", 8),
  "analytics.fetchAccount": pending("analytics.fetchAccount", 8),
  "analytics.learn": pending("analytics.learn", 8),
  "notify.deliver": pending("notify.deliver", 6),
  "billing.renew": pending("billing.renew", 7),
  "cron.dispatchScheduled": async () => undefined,
  "cron.refreshSocialTokens": async () => undefined,
  "cron.renewSubscriptions": async () => undefined,
  "cron.collectAnalytics": async () => undefined,
  "cron.monthlyCycle": async () => undefined,
};
