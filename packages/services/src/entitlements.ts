import { AppError, CREDIT_COSTS, UNLIMITED, isWithinLimit, type CreditOperation, type LimitKey, type PlanLimits } from "@marketmind/core";
import { prisma, type CreditReason, type CreditType, type Plan, type Subscription } from "@marketmind/db";

/**
 * Plan entitlements + AI credits. Every generation path calls `assertCanCreate` and `consumeCredits`,
 * so limits are enforced server-side regardless of what the UI shows.
 */

export interface TrialSettings {
  mode: "days" | "content";
  days: number;
  freePosts: number;
  freeReels: number;
  requireCard: boolean;
}

export const DEFAULT_TRIAL: TrialSettings = { mode: "days", days: 7, freePosts: 1, freeReels: 1, requireCard: false };

export async function getTrialSettings(): Promise<TrialSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: "trial" } });
  return { ...DEFAULT_TRIAL, ...((row?.value as Partial<TrialSettings>) ?? {}) };
}

const LIVE_STATUSES = ["TRIALING", "ACTIVE", "PAST_DUE"] as const;

export async function getActiveSubscription(businessId: string): Promise<(Subscription & { plan: Plan & { limits: { key: string; value: number }[] } }) | null> {
  return prisma.subscription.findFirst({
    where: { businessId, status: { in: [...LIVE_STATUSES] } },
    orderBy: { createdAt: "desc" },
    include: { plan: { include: { limits: true } } },
  });
}

export interface Entitlements {
  planKey: string | null;
  planName: string | null;
  status: "none" | "trialing" | "active" | "past_due";
  limits: PlanLimits;
  periodStart: Date;
  periodEnd: Date;
  subscriptionId: string | null;
}

/** Without a subscription, a business gets the admin-configured free trial allowance. */
async function freeTierLimits(): Promise<PlanLimits> {
  const t = await getTrialSettings();
  return {
    posts_per_month: t.freePosts, reels_per_month: t.freeReels, stories_per_month: 0, ai_images: t.freePosts + 1, ai_videos: t.freeReels,
    brand_accounts: 1, social_accounts: 1, team_members: 1, storage_mb: 500, analytics_level: 0,
  };
}

export async function getEntitlements(businessId: string): Promise<Entitlements> {
  const sub = await getActiveSubscription(businessId);
  if (!sub) {
    const now = new Date();
    return {
      planKey: null, planName: null, status: "none", limits: await freeTierLimits(),
      periodStart: new Date(now.getFullYear(), now.getMonth(), 1), periodEnd: new Date(now.getFullYear(), now.getMonth() + 1, 1), subscriptionId: null,
    };
  }
  return {
    planKey: sub.plan.key,
    planName: sub.plan.name,
    status: sub.status === "TRIALING" ? "trialing" : sub.status === "PAST_DUE" ? "past_due" : "active",
    limits: Object.fromEntries(sub.plan.limits.map((l) => [l.key, l.value])) as PlanLimits,
    periodStart: sub.currentPeriodStart,
    periodEnd: sub.currentPeriodEnd,
    subscriptionId: sub.id,
  };
}

export function limitOf(e: Entitlements, key: LimitKey): number {
  return e.limits[key] ?? 0;
}

export function featureEnabled(e: Entitlements, key: Extract<LimitKey, `feature.${string}`>): boolean {
  return (e.limits[key] ?? 0) > 0;
}

export type CountableType = "POST" | "REEL" | "STORY";

const TYPE_LIMIT: Record<CountableType, LimitKey> = { POST: "posts_per_month", REEL: "reels_per_month", STORY: "stories_per_month" };

export async function usageThisPeriod(businessId: string, e?: Entitlements) {
  const ent = e ?? (await getEntitlements(businessId));
  const rows = await prisma.contentItem.groupBy({
    by: ["type"],
    where: { businessId, createdAt: { gte: ent.periodStart, lt: ent.periodEnd }, status: { notIn: ["IDEA", "ARCHIVED", "REJECTED"] } },
    _count: true,
  });
  const by = Object.fromEntries(rows.map((r) => [r.type, r._count])) as Partial<Record<string, number>>;
  return {
    posts: (by.POST ?? 0) + (by.CAROUSEL ?? 0),
    reels: by.REEL ?? 0,
    stories: by.STORY ?? 0,
  };
}

export async function assertCanCreate(businessId: string, type: CountableType | "CAROUSEL", count = 1): Promise<void> {
  const e = await getEntitlements(businessId);
  if (e.status === "past_due") throw new AppError("SUBSCRIPTION_INACTIVE", "Subscription payment is past due");
  const t: CountableType = type === "CAROUSEL" ? "POST" : type;
  if (t === "STORY" && !featureEnabled(e, "feature.stories")) throw new AppError("PLAN_LIMIT_REACHED", "Stories are not included in this plan");
  const usage = await usageThisPeriod(businessId, e);
  const used = t === "POST" ? usage.posts : t === "REEL" ? usage.reels : usage.stories;
  if (!isWithinLimit(limitOf(e, TYPE_LIMIT[t]), used, count)) {
    throw new AppError("PLAN_LIMIT_REACHED", `${t} limit reached for this period`, { details: { type: t, used, limit: limitOf(e, TYPE_LIMIT[t]) } });
  }
}

export async function assertFeature(businessId: string, key: Extract<LimitKey, `feature.${string}`>): Promise<void> {
  const e = await getEntitlements(businessId);
  if (!featureEnabled(e, key)) throw new AppError("PLAN_LIMIT_REACHED", `Feature ${key} requires a higher plan`, { details: { feature: key } });
}

export async function assertLimitCount(businessId: string, key: LimitKey, current: number): Promise<void> {
  const e = await getEntitlements(businessId);
  const limit = limitOf(e, key);
  if (limit !== UNLIMITED && current >= limit) throw new AppError("PLAN_LIMIT_REACHED", `${key} limit reached`, { details: { key, limit } });
}

// ───────────── Credits ─────────────

export async function getCreditBalances(businessId: string): Promise<Record<CreditType, number>> {
  const rows = await prisma.creditBalance.findMany({ where: { businessId } });
  const out: Record<CreditType, number> = { GENERATION: 0, IMAGE: 0, VIDEO: 0 };
  for (const r of rows) out[r.type] = r.balance;
  return out;
}

export function creditCost(op: CreditOperation, units = 1): { type: CreditType; amount: number } {
  const c = CREDIT_COSTS[op];
  return { type: c.type, amount: Math.max(1, Math.ceil(c.amount * units)) };
}

/** Atomic: checks balance and debits in one transaction (no negative balances under concurrency). */
export async function consumeCredits(
  businessId: string,
  op: CreditOperation,
  units = 1,
  ref?: { refType: string; refId: string },
): Promise<{ type: CreditType; amount: number }> {
  const { type, amount } = creditCost(op, units);
  await prisma.$transaction(async (tx) => {
    const updated = await tx.creditBalance.updateMany({ where: { businessId, type, balance: { gte: amount } }, data: { balance: { decrement: amount } } });
    if (updated.count === 0) throw new AppError("INSUFFICIENT_CREDITS", `Not enough ${type} credits`, { details: { type, needed: amount } });
    await tx.creditLedger.create({ data: { businessId, type, delta: -amount, reason: "USAGE", refType: ref?.refType, refId: ref?.refId, note: op } });
  });
  return { type, amount };
}

export async function grantCredits(businessId: string, type: CreditType, amount: number, reason: CreditReason, note?: string, ref?: { refType: string; refId: string }) {
  if (amount === 0) return;
  await prisma.$transaction(async (tx) => {
    await tx.creditBalance.upsert({
      where: { businessId_type: { businessId, type } },
      create: { businessId, type, balance: Math.max(0, amount) },
      update: { balance: { increment: amount } },
    });
    await tx.creditLedger.create({ data: { businessId, type, delta: amount, reason, note, refType: ref?.refType, refId: ref?.refId } });
  });
}

/** Refund when a generation fails after credits were taken ("the credits did not go down"). */
export async function refundCredits(businessId: string, charge: { type: CreditType; amount: number }, note: string) {
  await grantCredits(businessId, charge.type, charge.amount, "REFUND", note);
}

/** Plan renewal: plan credits reset to the plan grant (unused plan credits do not roll over; purchased packs are added on top). */
export async function grantPlanCredits(businessId: string, plan: Pick<Plan, "generationCredits" | "imageCredits" | "videoCredits">) {
  const balances = await getCreditBalances(businessId);
  const target: Record<CreditType, number> = { GENERATION: plan.generationCredits, IMAGE: plan.imageCredits, VIDEO: plan.videoCredits };
  for (const type of Object.keys(target) as CreditType[]) {
    const delta = Math.max(0, target[type] - balances[type]);
    if (delta > 0) await grantCredits(businessId, type, delta, "PLAN_GRANT", "Billing period grant");
  }
}
