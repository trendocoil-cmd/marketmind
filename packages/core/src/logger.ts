/**
 * Minimal structured JSON logger. Swap for pino / a log drain later without touching call sites.
 * Never pass secrets in `ctx` — known secret-looking keys are redacted defensively.
 */
type Level = "debug" | "info" | "warn" | "error";

const REDACT = /token|secret|password|apikey|api_key|authorization|cookie/i;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== "object") return value;
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, REDACT.test(k) ? "[redacted]" : redact(v, depth + 1)]),
  );
}

function log(level: Level, scope: string, msg: string, ctx?: Record<string, unknown>) {
  if (level === "debug" && process.env.NODE_ENV === "production") return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, scope, msg, ...(ctx ? (redact(ctx) as object) : {}) });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
}

export function createLogger(scope: string) {
  return {
    debug: (msg: string, ctx?: Record<string, unknown>) => log("debug", scope, msg, ctx),
    info: (msg: string, ctx?: Record<string, unknown>) => log("info", scope, msg, ctx),
    warn: (msg: string, ctx?: Record<string, unknown>) => log("warn", scope, msg, ctx),
    error: (msg: string, ctx?: Record<string, unknown>) => log("error", scope, msg, ctx),
  };
}

export type Logger = ReturnType<typeof createLogger>;
