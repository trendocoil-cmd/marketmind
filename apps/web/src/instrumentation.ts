import type { Instrumentation } from "next";

/**
 * Runs once per server start. Without Redis (local dev / single-instance demo) the web server
 * also runs the scheduled jobs in-process; with Redis, the separate worker does it.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.REDIS_URL && process.env.INLINE_SCHEDULER !== "off") {
    const { startInlineScheduler } = await import("@marketmind/services/jobs/inline-scheduler");
    startInlineScheduler();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recordError } = await import("@marketmind/services/audit");
  await recordError(`web:${context.routeType}`, err, { context: { path: request.path, method: request.method, route: context.routePath } });
};
