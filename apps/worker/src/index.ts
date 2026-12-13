import { UnrecoverableError, Worker, type Job } from "bullmq";
import { CRON, JOB_QUEUE, QUEUES, type JobName, type QueueName } from "@marketmind/core";
import { getQueue, redisConnection } from "@marketmind/core/queue/client";
import { createLogger, toAppError } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { handlers } from "./handlers/index";

/**
 * Worker process: consumes every queue, runs the scheduler (repeatable cron jobs),
 * mirrors job state to JobRecord, and logs technical failures to SystemError for the admin panel.
 * Scale horizontally by running more instances; concurrency is per queue.
 */
const log = createLogger("worker");

const CONCURRENCY: Record<QueueName, number> = {
  [QUEUES.ai]: 5,
  [QUEUES.video]: 2,
  [QUEUES.publish]: 5,
  [QUEUES.analytics]: 3,
  [QUEUES.notifications]: 10,
  [QUEUES.billing]: 2,
  [QUEUES.maintenance]: 1,
};

async function process(job: Job) {
  const name = job.name as JobName;
  const handler = handlers[name];
  if (!handler) throw new Error(`No handler for job "${name}"`);
  log.info("job.start", { id: job.id, name, attempt: job.attemptsMade + 1 });
  const started = Date.now();
  let result: unknown;
  try {
    result = await handler(job.data as never, { job, log });
  } catch (err) {
    const appErr = toAppError(err);
    // Non-retryable errors (validation, token revoked, plan limit...) skip the remaining attempts.
    if (!appErr.retryable) throw new UnrecoverableError(`${appErr.code}: ${appErr.message}`);
    throw appErr;
  }
  log.info("job.done", { id: job.id, name, ms: Date.now() - started });
  return result;
}

async function onFailed(job: Job | undefined, err: Error) {
  if (!job) return;
  const unrecoverable = err instanceof UnrecoverableError || err.name === "UnrecoverableError";
  const appErr = unrecoverable ? toAppError(new Error(err.message)) : toAppError(err);
  const final = unrecoverable || job.attemptsMade >= (job.opts.attempts ?? 1);
  log.error("job.failed", { id: job.id, name: job.name, attempt: job.attemptsMade, final, code: appErr.code, error: appErr.message });
  if (!final) return;
  const data = job.data as { businessId?: string };
  await prisma.systemError
    .create({
      data: {
        source: `worker:${job.name}`,
        code: appErr.code,
        message: appErr.message,
        stack: appErr.stack?.slice(0, 4000),
        businessId: data.businessId,
        context: { jobId: job.id, attempts: job.attemptsMade },
      },
    })
    .catch((e) => log.error("Could not record SystemError", { error: (e as Error).message }));
  // Job-specific final-failure hooks (e.g. publish → notify owner + admin alert)
  await handlers[job.name as JobName]?.onFinalFailure?.(job.data as never, appErr).catch(() => undefined);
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
    const w = new Worker(queue, process, { connection, concurrency: CONCURRENCY[queue] });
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
