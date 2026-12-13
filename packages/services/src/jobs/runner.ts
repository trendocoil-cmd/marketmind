import { createLogger, toAppError, type AppError, type JobName, type JobPayloads } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { recordError } from "../audit";
import { handlers } from "./handlers";

/**
 * Shared job execution used by both the BullMQ worker and the inline dev driver:
 * mirrors status into JobRecord (admin visibility) and runs the final-failure hook once retries are exhausted.
 */
const log = createLogger("jobs");

export interface RunMeta {
  recordId?: string;
  attempt: number;
}

export async function runJob<N extends JobName>(name: N, payload: JobPayloads[N], meta: RunMeta): Promise<unknown> {
  const handler = handlers[name];
  if (!handler) throw new Error(`No handler for job "${name}"`);
  const started = Date.now();
  if (meta.recordId) {
    await prisma.jobRecord.update({ where: { id: meta.recordId }, data: { status: "RUNNING", attempts: meta.attempt } }).catch(() => undefined);
  }
  log.info("job.start", { name, attempt: meta.attempt });
  const result = await handler(payload, { log, attempt: meta.attempt });
  log.info("job.done", { name, ms: Date.now() - started });
  if (meta.recordId) {
    await prisma.jobRecord
      .update({ where: { id: meta.recordId }, data: { status: "SUCCEEDED", finishedAt: new Date(), result: result === undefined ? undefined : JSON.parse(JSON.stringify(result)) } })
      .catch(() => undefined);
  }
  return result;
}

export async function finalFailure<N extends JobName>(name: N, payload: JobPayloads[N], err: unknown, meta: RunMeta): Promise<void> {
  const e: AppError = toAppError(err);
  const businessId = (payload as { businessId?: string }).businessId ?? null;
  if (meta.recordId) {
    await prisma.jobRecord.update({ where: { id: meta.recordId }, data: { status: "FAILED", finishedAt: new Date(), error: `${e.code}: ${e.message}`.slice(0, 2000), attempts: meta.attempt } }).catch(() => undefined);
  }
  await recordError(`job:${name}`, e, { businessId, context: { attempts: meta.attempt, recordId: meta.recordId ?? null } });
  await handlers[name]?.onFinalFailure?.(payload, e).catch((hookErr) => log.error("onFinalFailure.failed", { name, error: (hookErr as Error).message }));
}
