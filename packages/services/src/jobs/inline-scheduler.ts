import { CRON, createLogger, type JobName } from "@marketmind/core";
import { dispatch, queueDriver } from "./dispatch";

/**
 * Development-only scheduler for the inline queue driver (no Redis): fires the same cron jobs
 * the BullMQ worker registers. Started once from the web server's instrumentation hook.
 */
const log = createLogger("inline-cron");
const g = globalThis as unknown as { __inlineCron?: boolean };

function matches(field: string, value: number): boolean {
  if (field === "*") return true;
  if (field.startsWith("*/")) return value % Number(field.slice(2)) === 0;
  return field.split(",").map(Number).includes(value);
}

function due(pattern: string, d: Date): boolean {
  const [min, hour, dom, mon, dow] = pattern.split(" ");
  return matches(min!, d.getUTCMinutes()) && matches(hour!, d.getUTCHours()) && matches(dom!, d.getUTCDate()) && matches(mon!, d.getUTCMonth() + 1) && matches(dow!, d.getUTCDay());
}

export function startInlineScheduler() {
  if (g.__inlineCron || queueDriver() !== "inline") return;
  g.__inlineCron = true;
  log.info("Inline scheduler started (development). Use REDIS_URL + the worker in production.");
  const tick = () => {
    const now = new Date();
    for (const [name, pattern] of Object.entries(CRON) as [JobName, string][]) {
      if (due(pattern, now)) void dispatch(name, {} as never).catch((e) => log.error("cron.dispatch.failed", { name, error: (e as Error).message }));
    }
  };
  // Align to the start of each minute.
  setTimeout(() => {
    tick();
    setInterval(tick, 60_000);
  }, 60_000 - (Date.now() % 60_000));
}
