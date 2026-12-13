import { prisma } from "@marketmind/db";

/** Super Admin metrics: growth, revenue (MRR), AI usage/cost and per-customer profitability. */

const LIVE = ["ACTIVE", "TRIALING", "PAST_DUE"] as const;
/** Fixed FX assumption for margin estimates (admin can refine later). */
const USD_TO_ILS = Number(process.env.ADMIN_USD_TO_ILS ?? 3.7);
const STORAGE_COST_PER_GB_MONTH_USD = 0.015;

function monthlyAmount(s: { priceAmount: number; interval: "MONTH" | "YEAR" }) {
  return s.interval === "YEAR" ? Math.round(s.priceAmount / 12) : s.priceAmount;
}

export async function adminOverview() {
  const now = new Date();
  const d30 = new Date(now.getTime() - 30 * 86400_000);
  const [users, businesses, activeSubs, trialing, signups30, canceled30, aiUsage30, videoUsage30, connections, failedPubs, openTickets, plans, recentErrors] = await Promise.all([
    prisma.user.count({ where: { status: { not: "DELETED" } } }),
    prisma.business.count({ where: { deletedAt: null } }),
    prisma.subscription.findMany({ where: { status: { in: ["ACTIVE", "PAST_DUE"] } }, include: { plan: true } }),
    prisma.subscription.count({ where: { status: "TRIALING" } }),
    prisma.user.count({ where: { createdAt: { gte: d30 } } }),
    prisma.subscription.count({ where: { canceledAt: { gte: d30 } } }),
    prisma.aIUsage.aggregate({ where: { createdAt: { gte: d30 } }, _sum: { costMicros: true, creditsUsed: true }, _count: true }),
    prisma.aIUsage.aggregate({ where: { createdAt: { gte: d30 }, kind: { in: ["VIDEO", "PRESENTER"] } }, _sum: { costMicros: true, units: true }, _count: true }),
    prisma.socialConnection.groupBy({ by: ["status"], _count: true }),
    prisma.publication.count({ where: { status: "FAILED", createdAt: { gte: d30 } } }),
    prisma.supportTicket.count({ where: { status: { not: "closed" } } }),
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.systemError.count({ where: { resolved: false } }),
  ]);
  const mrr = activeSubs.reduce((a, s) => a + monthlyAmount(s), 0);
  const byPlan = plans.map((p) => ({ key: p.key, name: p.name, count: activeSubs.filter((s) => s.planId === p.id).length, mrr: activeSubs.filter((s) => s.planId === p.id).reduce((a, s) => a + monthlyAmount(s), 0) }));

  // Signups per day (last 30d)
  const recentUsers = await prisma.user.findMany({ where: { createdAt: { gte: d30 } }, select: { createdAt: true } });
  const signupSeries = Array.from({ length: 30 }, (_, i) => {
    const day = new Date(d30.getTime() + (i + 1) * 86400_000).toISOString().slice(0, 10);
    return { date: day, count: recentUsers.filter((u) => u.createdAt.toISOString().slice(0, 10) === day).length };
  });

  return {
    users, businesses, activeSubscriptions: activeSubs.length, trialing, signups30, canceled30, mrr, currency: "ILS",
    aiCost30Usd: (aiUsage30._sum.costMicros ?? 0) / 1_000_000, aiCalls30: aiUsage30._count, credits30: aiUsage30._sum.creditsUsed ?? 0,
    videoCost30Usd: (videoUsage30._sum.costMicros ?? 0) / 1_000_000, videoSeconds30: videoUsage30._sum.units ?? 0, videoJobs30: videoUsage30._count,
    connections: Object.fromEntries(connections.map((c) => [c.status, c._count])), failedPublications30: failedPubs, openTickets, unresolvedErrors: recentErrors,
    byPlan, signupSeries,
  };
}

/** Revenue vs AI + storage cost per customer (last 30 days). */
export async function profitability(limit = 100) {
  const d30 = new Date(Date.now() - 30 * 86400_000);
  const businesses = await prisma.business.findMany({
    where: { deletedAt: null },
    take: limit,
    orderBy: { createdAt: "desc" },
    include: { subscriptions: { where: { status: { in: [...LIVE] } }, include: { plan: true }, take: 1, orderBy: { createdAt: "desc" } } },
  });
  const usage = await prisma.aIUsage.groupBy({ by: ["businessId", "kind"], where: { createdAt: { gte: d30 } }, _sum: { costMicros: true } });
  const storage = await prisma.mediaFile.groupBy({ by: ["businessId"], where: { deletedAt: null }, _sum: { sizeBytes: true } });
  return businesses
    .map((b) => {
      const sub = b.subscriptions[0];
      const revenue = sub ? monthlyAmount(sub) / 100 : 0; // ILS
      const cost = (k: string) => (usage.find((u) => u.businessId === b.id && u.kind === k)?._sum.costMicros ?? 0) / 1_000_000;
      const text = cost("TEXT");
      const image = cost("IMAGE");
      const video = cost("VIDEO") + cost("PRESENTER");
      const voice = cost("VOICE");
      const storageGb = (storage.find((s) => s.businessId === b.id)?._sum.sizeBytes ?? 0) / 1024 ** 3;
      const storageUsd = storageGb * STORAGE_COST_PER_GB_MONTH_USD;
      const totalCostIls = (text + image + video + voice + storageUsd) * USD_TO_ILS;
      return {
        businessId: b.id, name: b.name, plan: sub?.plan.name ?? "—", status: sub?.status ?? "NONE", revenueIls: revenue,
        costUsd: { text, image, video, voice, storage: storageUsd }, totalCostIls, marginIls: revenue - totalCostIls, marginPct: revenue ? (revenue - totalCostIls) / revenue : null,
      };
    })
    .sort((a, b) => b.revenueIls - a.revenueIls);
}
