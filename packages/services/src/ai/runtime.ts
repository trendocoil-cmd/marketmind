import { z } from "zod";
import {
  AppError,
  createLogger,
  type AIKind,
  type ChatMessage,
  type CreditOperation,
  type ImageRequest,
  type ProviderByKind,
  type UsageReport,
  type VideoRequest,
  type VoiceRequest,
  type PresenterRequest,
} from "@marketmind/core";
import { decrypt } from "@marketmind/core/crypto";
import { resolveChain, withFallback, withTimeout, type ProviderRecord, type ResolvedProvider } from "@marketmind/core/providers/ai/registry";
import { prisma, type AgentType } from "@marketmind/db";
import { consumeCredits, refundCredits } from "../entitlements";
import { registerAdapters } from "./adapters";

/**
 * The single entry point agents use to call AI. It:
 *  1. loads the enabled providers for the kind from the DB (priority order → fallbacks),
 *  2. charges credits up-front (refunded automatically on failure),
 *  3. runs with a timeout and provider fallback,
 *  4. records AIUsage (tokens, units, provider cost) for per-customer profitability.
 */
const log = createLogger("ai");

const ENV_KEYS: Partial<Record<string, string | undefined>> = {
  anthropic: process.env.ANTHROPIC_API_KEY,
  "openai-image": process.env.OPENAI_API_KEY,
};

async function loadChain<K extends AIKind>(kind: K): Promise<ResolvedProvider<K>[]> {
  registerAdapters();
  const rows = await prisma.aIProvider.findMany({ where: { kind, isEnabled: true }, orderBy: { priority: "asc" } });
  const records: ProviderRecord[] = [];
  for (const r of rows) {
    let apiKey: string | undefined;
    try {
      apiKey = r.apiKeyEncrypted ? decrypt(r.apiKeyEncrypted) : ENV_KEYS[r.key];
    } catch {
      log.error("provider.key.decrypt_failed", { provider: r.key });
    }
    // A real provider without credentials is skipped (falls through to the next one).
    if (r.key !== "mock" && !apiKey) continue;
    records.push({ id: r.id, key: r.key, model: r.model, apiKey, config: (r.config as Record<string, unknown> | null) ?? null, costPerUnit: r.costPerUnit });
  }
  // A real key in the environment works even before an admin creates the DB row.
  if (kind === "TEXT" && !records.some((r) => r.key === "anthropic") && process.env.ANTHROPIC_API_KEY) {
    records.unshift({ id: "", key: "anthropic", apiKey: process.env.ANTHROPIC_API_KEY });
  }
  // Mock is the last resort in development so every flow works without keys. Production never serves mock output
  // unless DEMO_MODE=true (sales demos / staging).
  const chain = resolveChain(kind, records);
  return process.env.NODE_ENV === "production" && process.env.DEMO_MODE !== "true" ? chain.filter((c) => c.provider.key !== "mock") : chain;
}

export interface AICallContext {
  businessId: string;
  agent?: AgentType;
  operation: string;
  agentRunId?: string;
  /** Credit operation to charge; omit for free internal calls. */
  credit?: { op: CreditOperation; units?: number };
}

async function recordUsage(ctx: AICallContext, kind: AIKind, record: ProviderRecord | null, usage: UsageReport | undefined, started: number, success: boolean, charged?: { type: string; amount: number }) {
  const units = usage?.units ?? 1;
  const costMicros =
    usage?.costMicros ??
    // costPerUnit is stored in 1/10,000 USD → micros = × 100
    Math.round((record?.costPerUnit ?? 0) * 100 * (usage?.inputTokens !== undefined ? ((usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)) / 1000 : units));
  await prisma.aIUsage
    .create({
      data: {
        businessId: ctx.businessId,
        providerId: record?.id || null,
        kind,
        agent: ctx.agent,
        operation: ctx.operation,
        inputTokens: usage?.inputTokens ? Math.round(usage.inputTokens) : null,
        outputTokens: usage?.outputTokens ? Math.round(usage.outputTokens) : null,
        units,
        costMicros: success ? costMicros : 0,
        creditType: (charged?.type as "GENERATION" | "IMAGE" | "VIDEO" | undefined) ?? null,
        creditsUsed: success ? (charged?.amount ?? 0) : 0,
        success,
        latencyMs: Date.now() - started,
        agentRunId: ctx.agentRunId,
      },
    })
    .catch((e) => log.error("usage.record.failed", { error: (e as Error).message }));
}

async function run<K extends AIKind, T>(
  kind: K,
  ctx: AICallContext,
  timeoutMs: number,
  fn: (p: ProviderByKind[K]) => Promise<T & { usage?: UsageReport }>,
): Promise<{ value: T & { usage?: UsageReport }; providerKey: string }> {
  const chain = await loadChain(kind);
  const charged = ctx.credit ? await consumeCredits(ctx.businessId, ctx.credit.op, ctx.credit.units ?? 1, { refType: "ai", refId: ctx.operation }) : undefined;
  const started = Date.now();
  try {
    const { value, used } = await withFallback(kind, chain, (p) => withTimeout(fn(p), timeoutMs, `${kind} ${ctx.operation}`));
    await recordUsage(ctx, kind, used.record, value.usage, started, true, charged);
    return { value, providerKey: used.provider.key };
  } catch (err) {
    if (charged) await refundCredits(ctx.businessId, charged, `Failed: ${ctx.operation}`);
    await recordUsage(ctx, kind, null, undefined, started, false);
    throw err;
  }
}

// ───────────── Public API ─────────────

export async function generateText(ctx: AICallContext, req: { system?: string; messages: ChatMessage[]; maxTokens?: number }) {
  const { value, providerKey } = await run("TEXT", ctx, 180_000, (p) => p.generate(req));
  return { text: value.text, providerKey };
}

/**
 * Structured generation: the schema is sent to the model (structured outputs) and the result is validated with zod.
 * `fixture` produces realistic deterministic output when only the mock provider is available (development / demos).
 */
export async function generateJson<S extends z.ZodType>(
  ctx: AICallContext,
  req: { system: string; prompt: string; schema: S; schemaName: string; maxTokens?: number; history?: ChatMessage[] },
  fixture: () => z.infer<S>,
): Promise<{ data: z.infer<S>; providerKey: string }> {
  const jsonSchema = strictJsonSchema(z.toJSONSchema(req.schema, { target: "draft-7" }) as Record<string, unknown>);
  const { value, providerKey } = await run("TEXT", ctx, 240_000, (p) =>
    p.generate({
      system: req.system,
      messages: [...(req.history ?? []), { role: "user", content: req.prompt }],
      maxTokens: req.maxTokens ?? 16000,
      jsonSchema: { name: req.schemaName, schema: jsonSchema },
    }),
  );
  if (providerKey === "mock") return { data: fixture(), providerKey };
  const parsed = req.schema.safeParse(value.json);
  if (!parsed.success) {
    log.warn("ai.json.invalid", { operation: ctx.operation, issues: parsed.error.issues.slice(0, 5) });
    throw new AppError("AI_PROVIDER_ERROR", `Invalid structured output for ${req.schemaName}`);
  }
  return { data: parsed.data, providerKey };
}

export async function generateImages(ctx: AICallContext, req: ImageRequest) {
  const { value, providerKey } = await run("IMAGE", { ...ctx, credit: ctx.credit ?? { op: "image.generate", units: req.count ?? 1 } }, 240_000, (p) => p.generate(req));
  return { images: value.images, providerKey };
}

export async function submitVideo(ctx: AICallContext, req: VideoRequest) {
  const { value, providerKey } = await run("VIDEO", { ...ctx, credit: ctx.credit ?? { op: "video.second", units: req.durationSec } }, 60_000, async (p) => ({ ...(await p.submit(req)), usage: { units: req.durationSec } }));
  return { jobId: value.jobId, providerKey };
}

export async function pollVideo(providerKey: string, jobId: string) {
  const chain = await loadChain("VIDEO");
  const entry = chain.find((c) => c.provider.key === providerKey);
  if (!entry) throw new AppError("VIDEO_GENERATION_FAILED", `Video provider ${providerKey} is no longer available`);
  return entry.provider.poll(jobId);
}

export async function submitPresenter(ctx: AICallContext, req: PresenterRequest) {
  const { value, providerKey } = await run("PRESENTER", { ...ctx, credit: ctx.credit ?? { op: "video.presenter" } }, 60_000, async (p) => ({ ...(await p.submit(req)), usage: { units: 1 } }));
  return { jobId: value.jobId, providerKey };
}

export async function pollPresenter(providerKey: string, jobId: string) {
  const chain = await loadChain("PRESENTER");
  const entry = chain.find((c) => c.provider.key === providerKey);
  if (!entry) throw new AppError("VIDEO_GENERATION_FAILED", `Presenter provider ${providerKey} is no longer available`);
  return entry.provider.poll(jobId);
}

export async function synthesizeVoice(ctx: AICallContext, req: VoiceRequest) {
  const { value, providerKey } = await run("VOICE", { ...ctx, credit: ctx.credit ?? { op: "voice.generate" } }, 120_000, (p) => p.synthesize(req));
  return { audio: value.audio, providerKey };
}

/** Which providers are live (non-mock) per kind — shown in admin and used to label "demo mode" in the UI. */
export async function providerStatus(): Promise<Record<AIKind, string[]>> {
  const out = {} as Record<AIKind, string[]>;
  for (const kind of ["TEXT", "IMAGE", "VIDEO", "VOICE", "PRESENTER"] as AIKind[]) {
    out[kind] = (await loadChain(kind)).map((c) => c.provider.key);
  }
  return out;
}

/**
 * Structured outputs require every object to list all properties as required and forbid extras.
 * zod's JSON Schema is close; this normalises it recursively.
 */
function strictJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (!node || typeof node !== "object") return node;
    const n = { ...(node as Record<string, unknown>) };
    delete n.$schema;
    if (n.type === "object" && n.properties && typeof n.properties === "object") {
      n.properties = Object.fromEntries(Object.entries(n.properties as Record<string, unknown>).map(([k, v]) => [k, visit(v)]));
      n.required = Object.keys(n.properties as object);
      n.additionalProperties = false;
    }
    for (const key of ["items", "anyOf", "oneOf", "allOf", "definitions", "$defs"]) {
      if (n[key]) n[key] = key === "definitions" || key === "$defs" ? Object.fromEntries(Object.entries(n[key] as Record<string, unknown>).map(([k, v]) => [k, visit(v)])) : visit(n[key]);
    }
    // Numeric/string constraints that structured outputs may not support are dropped; zod still validates them.
    for (const key of ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems", "pattern", "format"]) delete n[key];
    return n;
  };
  return visit(schema) as Record<string, unknown>;
}
