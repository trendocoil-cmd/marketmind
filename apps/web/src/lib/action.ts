import "server-only";
import { AppError, createLogger, toAppError } from "@marketmind/core";
import { recordError } from "@marketmind/services/audit";
import { z } from "zod";
import { translateKey } from "@/i18n/server";

const log = createLogger("action");

export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; code: string; fieldErrors?: Record<string, string> };

/** Friendly, localized message for any error. Internals never leak to the browser. */
export async function friendlyError(err: unknown): Promise<{ error: string; code: string }> {
  const e = toAppError(err);
  if (e.code === "INTERNAL") {
    log.error("unhandled", { error: e.message });
    await recordError("web:action", err);
  }
  const msg = (await translateKey(e.userMessageKey)) ?? (await translateKey(`errors.${e.code}`)) ?? (await translateKey("errors.INTERNAL"))!;
  return { error: msg, code: e.code };
}

/** Next's redirect()/notFound() throw control-flow errors that must propagate. */
function isNextControlFlow(err: unknown) {
  const digest = (err as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK") || digest === "NEXT_NOT_FOUND");
}

/** Run server-side work and turn any failure into a friendly ActionResult. */
export async function run<T>(fn: () => Promise<T>, message?: string): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn(), message };
  } catch (err) {
    if (isNextControlFlow(err)) throw err;
    return { ok: false, ...(await friendlyError(err)) };
  }
}

async function validate<S extends z.ZodType>(schema: S, input: unknown): Promise<{ ok: true; data: z.infer<S> } | { ok: false; error: string; code: string; fieldErrors: Record<string, string> }> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const fieldErrors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const k = issue.path.join(".");
    if (!fieldErrors[k]) fieldErrors[k] = issue.message.startsWith("@") ? ((await translateKey(issue.message.slice(1))) ?? issue.message) : ((await translateKey("errors.VALIDATION")) ?? issue.message);
  }
  return { ok: false, error: (await translateKey("errors.VALIDATION"))!, code: "VALIDATION", fieldErrors };
}

/** Typed server action taking a plain object input (call from client code). */
export function action<S extends z.ZodType, T>(schema: S, fn: (input: z.infer<S>) => Promise<T>) {
  return async (input: z.input<S>): Promise<ActionResult<T>> => {
    const v = await validate(schema, input);
    if (!v.ok) return v;
    return run(() => fn(v.data));
  };
}

/** Converts FormData into an object (repeated keys → arrays; empty strings → undefined). */
export function formToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of new Set(fd.keys())) {
    if (key.startsWith("$ACTION")) continue;
    const all = fd.getAll(key).filter((v) => typeof v === "string") as string[];
    const vals = all.map((v) => (v === "" ? undefined : v));
    out[key] = key.endsWith("[]") ? vals.filter(Boolean) : vals[0];
  }
  for (const k of Object.keys(out)) if (k.endsWith("[]")) { out[k.slice(0, -2)] = out[k]; delete out[k]; }
  // "a.b" → { a: { b } } (one level of nesting is all forms need; prototype keys are refused).
  for (const k of Object.keys(out)) {
    const dot = k.indexOf(".");
    if (dot <= 0) continue;
    const [head, tail] = [k.slice(0, dot), k.slice(dot + 1)];
    if ([head, tail].some((x) => x === "__proto__" || x === "constructor" || x === "prototype")) { delete out[k]; continue; }
    const obj = (typeof out[head] === "object" && out[head] !== null && !Array.isArray(out[head]) ? out[head] : {}) as Record<string, unknown>;
    if (out[k] !== undefined) obj[tail] = out[k];
    out[head] = obj;
    delete out[k];
  }
  return out;
}

/** Server action for `useActionState` + <form action>. */
export function formAction<S extends z.ZodType, T>(schema: S, fn: (input: z.infer<S>) => Promise<T>) {
  return async (_prev: ActionResult<T> | null, fd: FormData): Promise<ActionResult<T>> => {
    const v = await validate(schema, formToObject(fd));
    if (!v.ok) return v;
    return run(() => fn(v.data));
  };
}

export { AppError };
