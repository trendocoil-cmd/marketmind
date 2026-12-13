import { DEFAULT_RETRY, JOB_QUEUE, RETRY, createLogger, toAppError, type JobName, type JobPayloads } from "@marketmind/core";
import { prisma } from "@marketmind/db";

/**
 * Producer API used everywhere (web + worker): `dispatch("publish.content", {...})`.
 *
 * Driver:
 *  - REDIS_URL set → BullMQ (production: separate worker process, retries, cron).
 *  - otherwise     → in-process "inline" driver for local development: same handlers, same retry policy,
 *                    run asynchronously after the HTTP response. Never use inline in production.
 */
const log = createLogger("dispatch");

export interface DispatchOptions {
  delayMs?: number;
  jobId?: string;
  priority?: number;
}

export function queueDriver(): "bullmq" | "inline" {
  return process.env.REDIS_URL ? "bullmq" : "inline";
}

export async function dispatch<N extends JobName>(name: N, payload: JobPayloads[N], opts: DispatchOptions = {}): Promise<string> {
  const businessId = (payload as { businessId?: string }).businessId ?? null;
  // Cron ticks are not mirrored (they run every minute); everything else is visible in Admin → Jobs.
  const record = name.startsWith("cron.")
    ? null
    : await prisma.jobRecord.create({ data: { queue: JOB_QUEUE[name], name, businessId, status: "QUEUED", payload: payload as object } });
  if (queueDriver() === "bullmq") {
    const { enqueue } = await import("@marketmind/core/queue/client");
    const job = await enqueue(name, { ...payload, __recordId: record?.id } as JobPayloads[N], { ...opts, jobId: opts.jobId ?? record?.id });
    if (record) await prisma.jobRecord.update({ where: { id: record.id }, data: { bullJobId: job.id ?? null } }).catch(() => undefined);
  } else {
    runInline(name, payload, record?.id, opts.delayMs ?? 0);
  }
  return record?.id ?? name;
}

// ───────────── Inline driver (development) ─────────────

const g = globalThis as unknown as { __inlineRunning?: Set<string> };

function runInline<N extends JobName>(name: N, payload: JobPayloads[N], recordId: string | undefined, delayMs: number, attempt = 1) {
  g.__inlineRunning ??= new Set();
  const retry = RETRY[name] ?? DEFAULT_RETRY;
  setTimeout(async () => {
    const { runJob, finalFailure } = await import("./runner");
    try {
      await runJob(name, payload, { recordId, attempt });
    } catch (err) {
      const e = toAppError(err);
      if (e.retryable && attempt < retry.attempts) {
        // Shorter backoff in dev so flows don't stall.
        const backoff = Math.min(retry.backoffMs, 5000) * 2 ** (attempt - 1);
        log.warn("inline.retry", { name, attempt, backoff, error: e.message });
        runInline(name, payload, recordId, backoff, attempt + 1);
      } else {
        await finalFailure(name, payload, e, { recordId, attempt });
      }
    }
  }, delayMs);
}
