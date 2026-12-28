/**
 * Queue + job contracts shared by the web app (producer) and the worker (consumer).
 * Heavy work never runs inside an HTTP request — the API enqueues and returns immediately.
 */

export const QUEUES = {
  ai: "ai-generation", // text/strategy/captions/images
  video: "video-generation", // reels: long-running, low concurrency
  publish: "publishing",
  analytics: "analytics",
  notifications: "notifications",
  billing: "billing",
  maintenance: "maintenance",
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export interface ReelSceneJob {
  scene: number;
  kind: "VIDEO" | "PRESENTER";
  providerKey: string;
  jobId: string;
  mediaId?: string;
  error?: string;
  /** Credits taken at submit; refunded if the vendor fails this clip. */
  charged?: { op: "video.second" | "video.presenter"; units: number };
  /** Already re-rendered once after failing the quality review. */
  retried?: boolean;
}

export interface JobPayloads {
  // ai
  "business.research": { businessId: string; agentRunId: string };
  "strategy.monthly": { businessId: string; month: string; agentRunId: string };
  "calendar.generate": { businessId: string; strategyId: string; agentRunId: string };
  "onboarding.firstPlan": { businessId: string; agentRunId: string };
  "brand.autofill": { businessId: string; agentRunId: string; replace?: boolean };
  "instagram.audit": { businessId: string; agentRunId: string };
  "competitor.research": { businessId: string; agentRunId: string };
  "creative.playbook": { businessId: string; agentRunId: string };
  "content.generatePost": { businessId: string; contentItemId: string; agentRunId?: string };
  "content.revise": { businessId: string; contentItemId: string; approvalId?: string; request: string; userId?: string; regenerateVisual?: boolean };
  "content.generateMonth": { businessId: string; strategyId: string };
  "content.produce": { businessId: string; contentItemId: string };
  "image.generate": { businessId: string; contentItemId: string; versionId: string };
  "report.monthly": { businessId: string; month: string };
  "assistant.reply": { businessId: string; threadId: string; userId: string };
  // video
  "reel.generate": { businessId: string; contentItemId: string; agentRunId?: string };
  /** Polls every scene clip still rendering at the vendors; when all are done → reel.compose. */
  "reel.render": { businessId: string; contentItemId: string; versionId: string; startedAt: number; jobs: ReelSceneJob[] };
  /** Stitches scenes + voiceover + subtitles + logo into the final 9:16 Reel (ffmpeg). `clips`: scene index → media id. */
  "reel.compose": { businessId: string; contentItemId: string; versionId: string; clips: Record<string, string> };
  // publishing
  "publish.content": { businessId: string; contentItemId: string; publicationId: string };
  // analytics
  "analytics.fetchContent": { businessId: string; contentItemId: string };
  "analytics.fetchAccount": { businessId: string; connectionId: string };
  "analytics.learn": { businessId: string };
  // notifications
  "notify.deliver": { notificationId: string; channel: "EMAIL" | "WHATSAPP" | "PUSH" };
  // billing
  "billing.renew": { subscriptionId: string };
  // maintenance (repeatable)
  "cron.dispatchScheduled": Record<string, never>;
  "cron.refreshSocialTokens": Record<string, never>;
  "cron.renewSubscriptions": Record<string, never>;
  "cron.collectAnalytics": Record<string, never>;
  "cron.monthlyCycle": Record<string, never>;
  "cron.produceDue": Record<string, never>;
  "cron.recoverStuck": Record<string, never>;
}

export type JobName = keyof JobPayloads;

/** Which queue each job goes to. */
export const JOB_QUEUE: Record<JobName, QueueName> = {
  "business.research": QUEUES.ai,
  "strategy.monthly": QUEUES.ai,
  "calendar.generate": QUEUES.ai,
  "onboarding.firstPlan": QUEUES.ai,
  "brand.autofill": QUEUES.ai,
  "instagram.audit": QUEUES.ai,
  "competitor.research": QUEUES.ai,
  "creative.playbook": QUEUES.ai,
  "content.generatePost": QUEUES.ai,
  "content.revise": QUEUES.ai,
  "content.generateMonth": QUEUES.ai,
  "content.produce": QUEUES.ai,
  "image.generate": QUEUES.ai,
  "report.monthly": QUEUES.ai,
  "assistant.reply": QUEUES.ai,
  "reel.generate": QUEUES.video,
  "reel.render": QUEUES.video,
  "reel.compose": QUEUES.video,
  "publish.content": QUEUES.publish,
  "analytics.fetchContent": QUEUES.analytics,
  "analytics.fetchAccount": QUEUES.analytics,
  "analytics.learn": QUEUES.analytics,
  "notify.deliver": QUEUES.notifications,
  "billing.renew": QUEUES.billing,
  "cron.dispatchScheduled": QUEUES.maintenance,
  "cron.refreshSocialTokens": QUEUES.maintenance,
  "cron.renewSubscriptions": QUEUES.maintenance,
  "cron.collectAnalytics": QUEUES.maintenance,
  "cron.monthlyCycle": QUEUES.maintenance,
  "cron.produceDue": QUEUES.maintenance,
  "cron.recoverStuck": QUEUES.maintenance,
};

/** Retry policy: exponential backoff. Publishing: 3 attempts, then user notification + admin alert. */
export const RETRY: Partial<Record<JobName, { attempts: number; backoffMs: number }>> = {
  "publish.content": { attempts: 3, backoffMs: 60_000 },
  "reel.render": { attempts: 3, backoffMs: 30_000 }, // each run polls once and re-enqueues itself while the render is in progress
  "reel.compose": { attempts: 2, backoffMs: 30_000 },
  "brand.autofill": { attempts: 2, backoffMs: 20_000 }, // web search is billed per call: one retry only
  "notify.deliver": { attempts: 5, backoffMs: 15_000 },
  "billing.renew": { attempts: 3, backoffMs: 6 * 3600_000 },
};
export const DEFAULT_RETRY = { attempts: 3, backoffMs: 10_000 };

/** Recurring schedules (cron syntax, server timezone UTC). */
export const CRON: Partial<Record<JobName, string>> = {
  "cron.dispatchScheduled": "* * * * *", // every minute: enqueue due posts
  "cron.refreshSocialTokens": "0 3 * * *",
  "cron.renewSubscriptions": "0 * * * *",
  "cron.collectAnalytics": "0 */6 * * *",
  "cron.monthlyCycle": "0 6 * * *", // daily: 25th → next month strategy + calendar; 1st → monthly reports
  "cron.produceDue": "5 * * * *", // hourly: produce planned ideas that entered their lead window (just-in-time)
  "cron.recoverStuck": "*/10 * * * *", // content left "in production" by a crashed job: finish it or say it failed
};
