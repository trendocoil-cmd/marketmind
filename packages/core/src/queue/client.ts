import { Queue, type ConnectionOptions, type JobsOptions } from "bullmq";
import { DEFAULT_RETRY, JOB_QUEUE, RETRY, type JobName, type JobPayloads, type QueueName } from "./jobs";

/**
 * Producer side of the queue system (used by the web app and by workers that chain jobs).
 * Works with Upstash Redis (rediss://) or any Redis 6+.
 */
export function redisConnection(): ConnectionOptions {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL is not set");
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: u.username || undefined,
    password: decodeURIComponent(u.password) || undefined,
    tls: u.protocol === "rediss:" ? {} : undefined,
    maxRetriesPerRequest: null, // required by BullMQ workers
  };
}

const g = globalThis as unknown as { __queues?: Map<QueueName, Queue> };

export function getQueue(name: QueueName): Queue {
  g.__queues ??= new Map();
  let q = g.__queues.get(name);
  if (!q) {
    q = new Queue(name, { connection: redisConnection() });
    g.__queues.set(name, q);
  }
  return q;
}

export interface EnqueueOptions {
  delayMs?: number;
  /** Idempotency: the same jobId is never enqueued twice while it exists. */
  jobId?: string;
  priority?: number; // 1 = highest (Pro plan "priority generation")
}

export async function enqueue<N extends JobName>(name: N, payload: JobPayloads[N], opts: EnqueueOptions = {}) {
  const retry = RETRY[name] ?? DEFAULT_RETRY;
  const jobOpts: JobsOptions = {
    attempts: retry.attempts,
    backoff: { type: "exponential", delay: retry.backoffMs },
    removeOnComplete: { age: 7 * 24 * 3600, count: 5000 },
    removeOnFail: { age: 30 * 24 * 3600 },
    delay: opts.delayMs,
    // BullMQ rejects ":" in custom ids ("Custom Id cannot contain :"); keep callers' readable ids working.
    jobId: opts.jobId?.replace(/:/g, "_"),
    priority: opts.priority,
  };
  return getQueue(JOB_QUEUE[name]).add(name, payload, jobOpts);
}
