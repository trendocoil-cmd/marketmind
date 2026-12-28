import { UnrecoverableError, Worker, type Job } from "bullmq";
import { CRON, JOB_QUEUE, QUEUES, createLogger, toAppError, type JobName, type QueueName } from "@marketmind/core";
import sharp from "sharp";
import { getQueue, redisConnection } from "@marketmind/core/queue/client";
import { prisma } from "@marketmind/db";
import { finalFailure, runJob } from "@marketmind/services/jobs/runner";

/**
 * Worker process: consumes every queue, runs the scheduler (repeatable cron jobs), mirrors job state
 * to JobRecord and logs technical failures for the admin panel. Handlers live in @marketmind/services
 * (shared with the dev inline driver). Scale horizontally by running more instances.
 */
const log = createLogger("worker");

// Pictures are processed one at a time with no cache: on a 1 GB host the memory belongs to the video encoder.
sharp.cache(false);
sharp.concurrency(1);

const CONCURRENCY: Record<QueueName, number> = {
  [QUEUES.ai]: 5,
  // Each video job runs Chromium + ffmpeg; 1GB hosts fit one at a time (WORKER_VIDEO_CONCURRENCY to raise).
  [QUEUES.video]: Math.max(1, Number(globalThis.process.env.WORKER_VIDEO_CONCURRENCY) || 1),
  [QUEUES.publish]: 5,
  [QUEUES.analytics]: 3,
  [QUEUES.notifications]: 10,
  [QUEUES.billing]: 2,
  [QUEUES.maintenance]: 1,
};

type Payload = Record<string, unknown> & { __recordId?: string };

async function process(job: Job<Payload>) {
  const { __recordId, ...data } = job.data;
  try {
    return await runJob(job.name as JobName, data as never, { recordId: __recordId, attempt: job.attemptsMade + 1 });
  } catch (err) {
    const appErr = toAppError(err);
    // Non-retryable errors (validation, token revoked, plan limit...) skip the remaining attempts.
    if (!appErr.retryable) {
      await finalFailure(job.name as JobName, data as never, appErr, { recordId: __recordId, attempt: job.attemptsMade + 1 });
      throw new UnrecoverableError(`${appErr.code}: ${appErr.message}`);
    }
    throw appErr;
  }
}

async function onFailed(job: Job<Payload> | undefined, err: Error) {
  if (!job) return;
  if (err instanceof UnrecoverableError || err.name === "UnrecoverableError") return; // already handled
  // A job whose process died twice (e.g. out of memory) is given up by the queue whatever attempts are left:
  // without this the content would stay "in production" forever and nobody would be told.
  const final = /stalled more than allowable/i.test(err.message) || job.attemptsMade >= (job.opts.attempts ?? 1);
  log.warn("job.failed", { id: job.id, name: job.name, attempt: job.attemptsMade, final, error: err.message });
  if (!final) return;
  const { __recordId, ...data } = job.data;
  await finalFailure(job.name as JobName, data as never, err, { recordId: __recordId, attempt: job.attemptsMade });
}

async function registerCron() {
  for (const [name, pattern] of Object.entries(CRON) as [JobName, string][]) {
    await getQueue(JOB_QUEUE[name]).upsertJobScheduler(name, { pattern }, { name, data: {} });
    log.info("cron.registered", { name, pattern });
  }
}

async function main() {
  const connection = redisConnection();
  const workers = (Object.values(QUEUES) as QueueName[]).map((queue) => {
    const w = new Worker<Payload>(queue, process, { connection, concurrency: CONCURRENCY[queue] });
    w.on("failed", onFailed);
    w.on("error", (e) => log.error("worker.error", { queue, error: e.message }));
    return w;
  });
  await registerCron();
  log.info("Worker started", { queues: Object.values(QUEUES) });

  const shutdown = async (signal: string) => {
    log.info("Shutting down", { signal });
    await Promise.all(workers.map((w) => w.close()));
    await prisma.$disconnect();
    globalThis.process.exit(0);
  };
  globalThis.process.on("SIGINT", () => void shutdown("SIGINT"));
  globalThis.process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((e) => {
  log.error("Worker crashed on startup", { error: (e as Error).message });
  globalThis.process.exit(1);
});
