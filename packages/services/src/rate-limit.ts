import { AppError, createLogger } from "@marketmind/core";

const log = createLogger("rate-limit");

/**
 * Fixed-window rate limiter. Uses Redis when REDIS_URL is set (shared across instances),
 * otherwise an in-process map (fine for a single dev server).
 */
export interface RateRule {
  /** Max hits per window. */
  limit: number;
  windowSec: number;
}

export const RATE_RULES = {
  login: { limit: 8, windowSec: 600 },
  signup: { limit: 5, windowSec: 3600 },
  passwordReset: { limit: 5, windowSec: 3600 },
  upload: { limit: 60, windowSec: 600 },
  aiGenerate: { limit: 30, windowSec: 600 },
  chat: { limit: 40, windowSec: 600 },
  contact: { limit: 5, windowSec: 3600 },
  webhook: { limit: 600, windowSec: 60 },
  api: { limit: 300, windowSec: 60 },
} satisfies Record<string, RateRule>;

export type RateRuleName = keyof typeof RATE_RULES;

const memory = new Map<string, { count: number; resetAt: number }>();
let lastSweep = Date.now();

function memoryHit(key: string, rule: RateRule) {
  const now = Date.now();
  if (now - lastSweep > 60_000) {
    for (const [k, v] of memory) if (v.resetAt < now) memory.delete(k);
    lastSweep = now;
  }
  const cur = memory.get(key);
  if (!cur || cur.resetAt < now) {
    memory.set(key, { count: 1, resetAt: now + rule.windowSec * 1000 });
    return { count: 1, resetAt: now + rule.windowSec * 1000 };
  }
  cur.count++;
  return cur;
}

type RedisLike = { incr(k: string): Promise<number>; expire(k: string, s: number): Promise<unknown>; ttl(k: string): Promise<number> };
let redisPromise: Promise<RedisLike | null> | null = null;

function redis(): Promise<RedisLike | null> {
  if (!process.env.REDIS_URL) return Promise.resolve(null);
  redisPromise ??= import("ioredis")
    .then((m) => {
      const Redis = (m as unknown as { default: new (url: string, o: object) => RedisLike }).default;
      return new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false });
    })
    .catch((e) => {
      log.warn("redis.unavailable", { error: String(e) });
      return null;
    });
  return redisPromise;
}

/** Returns remaining hits; throws RATE_LIMITED when exceeded. */
export async function rateLimit(name: RateRuleName, identifier: string, rule: RateRule = RATE_RULES[name]): Promise<number> {
  const key = `rl:${name}:${identifier}`;
  let count: number;
  const r = await redis();
  if (r) {
    try {
      count = await r.incr(key);
      if (count === 1) await r.expire(key, rule.windowSec);
    } catch {
      count = memoryHit(key, rule).count; // Redis hiccup → degrade gracefully
    }
  } else {
    count = memoryHit(key, rule).count;
  }
  if (count > rule.limit) {
    throw new AppError("RATE_LIMITED", `Rate limit ${name} exceeded`, { details: { name } });
  }
  return rule.limit - count;
}

/** Reset a key (e.g. after a successful login). Memory only; Redis keys simply expire. */
export function resetRateLimit(name: RateRuleName, identifier: string) {
  memory.delete(`rl:${name}:${identifier}`);
}
