import { AppError } from "../../errors";
import { createLogger } from "../../logger";
import { mockImage, mockPresenter, mockText, mockVideo, mockVoice } from "./mock";
import type { AIKind, ProviderByKind, ProviderRuntimeConfig } from "./types";

/**
 * Provider registry.
 *  1. Adapters register a factory under (kind, key).
 *  2. The app loads enabled AIProvider rows (ordered by priority) from the DB and passes them to `resolveChain`.
 *  3. `withFallback` tries each provider in order; failures move on to the next (fallback provider).
 * Adding a new vendor = write one adapter file + register it. No agent code changes.
 */

type Factory<K extends AIKind> = (cfg: ProviderRuntimeConfig) => ProviderByKind[K];

const factories: { [K in AIKind]: Map<string, Factory<K>> } = {
  TEXT: new Map([["mock", () => mockText]]),
  IMAGE: new Map([["mock", () => mockImage]]),
  VIDEO: new Map([["mock", () => mockVideo]]),
  VOICE: new Map([["mock", () => mockVoice]]),
  PRESENTER: new Map([["mock", () => mockPresenter]]),
};

const log = createLogger("ai-registry");

export function registerProvider<K extends AIKind>(kind: K, key: string, factory: Factory<K>) {
  factories[kind].set(key, factory);
}

export function availableAdapters(kind: AIKind): string[] {
  return [...factories[kind].keys()];
}

export interface ProviderRecord {
  id: string;
  key: string;
  model?: string | null;
  apiKey?: string; // already decrypted
  config?: Record<string, unknown> | null;
  costPerUnit?: number;
}

export interface ResolvedProvider<K extends AIKind> {
  record: ProviderRecord | null;
  provider: ProviderByKind[K];
}

export function resolveChain<K extends AIKind>(kind: K, records: ProviderRecord[]): ResolvedProvider<K>[] {
  const chain: ResolvedProvider<K>[] = [];
  for (const record of records) {
    const factory = factories[kind].get(record.key) as Factory<K> | undefined;
    if (!factory) {
      log.warn("No adapter registered for provider", { kind, key: record.key });
      continue;
    }
    chain.push({
      record,
      provider: factory({ apiKey: record.apiKey, model: record.model ?? undefined, config: record.config ?? undefined }),
    });
  }
  // Mock is always the last resort outside production, so flows never dead-end in dev.
  if (process.env.NODE_ENV !== "production" && !chain.some((c) => c.provider.key === "mock")) {
    chain.push({ record: null, provider: (factories[kind].get("mock") as Factory<K>)({}) });
  }
  return chain;
}

export async function withFallback<K extends AIKind, T>(
  kind: K,
  chain: ResolvedProvider<K>[],
  fn: (p: ProviderByKind[K], record: ProviderRecord | null) => Promise<T>,
): Promise<{ value: T; used: ResolvedProvider<K> }> {
  if (chain.length === 0) throw new AppError("AI_NO_PROVIDER", `No ${kind} provider configured`);
  let lastErr: unknown;
  for (const entry of chain) {
    try {
      return { value: await fn(entry.provider, entry.record), used: entry };
    } catch (err) {
      lastErr = err;
      log.warn("Provider failed, trying fallback", { kind, key: entry.provider.key, error: (err as Error).message });
    }
  }
  throw new AppError("AI_PROVIDER_ERROR", `All ${kind} providers failed`, { cause: lastErr });
}

/** Rejects with AI_TIMEOUT if `promise` does not settle in time. */
export function withTimeout<T>(promise: Promise<T>, ms: number, label = "AI call"): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new AppError("AI_TIMEOUT", `${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}
