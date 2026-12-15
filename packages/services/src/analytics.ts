import { prewarmTranslations } from "./localize";
import { z } from "zod";
import { AppError, createLogger } from "@marketmind/core";
import { prisma, type ContentType, type InsightScope, type Locale, type Prisma } from "@marketmind/db";
import { generateJson } from "./ai/runtime";
import { agentSystemPrompt, loadBrandBrain, pick } from "./agents/brand";
import { dispatch } from "./jobs/dispatch";
import { notify } from "./notifications";
import { credentialsOf, markExpired, socialProvider } from "./social/connections";
import { localHour, localWeekday, monthRange, nextMonthKey } from "./time";

/**
 * Analytics Agent: collects metrics, discovers what works for THIS business and feeds it back
 * into the Brand Brain (PerformanceInsight), which every future generation reads.
 */
const log = createLogger("analytics");

// ───────────── Collection ─────────────

/** A rejected token means the owner must reconnect: mark the connection expired (owners are notified once)
 *  instead of failing every few hours in silence. */
async function expireOnAuthError<T>(connection: Parameters<typeof markExpired>[0], call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof AppError && err.code === "SOCIAL_TOKEN_EXPIRED") await markExpired(connection, err.message);
    throw err;
  }
}

export async function fetchContentMetrics(businessId: string, contentItemId: string) {
  const pub = await prisma.publication.findFirst({ where: { contentItemId, status: "SUCCEEDED", contentItem: { businessId } }, include: { connection: true }, orderBy: { publishedAt: "desc" } });
  if (!pub?.externalId || pub.connection.status !== "CONNECTED") return null;
  const m = await expireOnAuthError(pub.connection, () => socialProvider(pub.platform).getMediaMetrics(credentialsOf(pub.connection), pub.externalId!));
  const reach = m.reach ?? 0;
  const interactions = (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0);
  return prisma.contentAnalytics.create({
    data: {
      contentItemId, views: m.views ?? 0, reach, impressions: m.impressions ?? 0, likes: m.likes ?? 0, comments: m.comments ?? 0, shares: m.shares ?? 0, saves: m.saves ?? 0, clicks: m.clicks ?? 0,
      engagementRate: reach > 0 ? interactions / reach : 0, raw: (m.raw ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

export async function fetchAccountMetrics(businessId: string, connectionId: string) {
  const c = await prisma.socialConnection.findFirst({ where: { id: connectionId, businessId, status: "CONNECTED" } });
  if (!c) return null;
  const until = new Date();
  const since = new Date(until.getTime() - 7 * 86400_000);
  const rows = await expireOnAuthError(c, () => socialProvider(c.platform).getAccountMetrics(credentialsOf(c), since, until));
  for (const r of rows) {
    const date = new Date(Date.UTC(r.date.getUTCFullYear(), r.date.getUTCMonth(), r.date.getUTCDate()));
    const prev = await prisma.accountAnalytics.findFirst({ where: { connectionId, date: { lt: date } }, orderBy: { date: "desc" } });
    await prisma.accountAnalytics.upsert({
      where: { connectionId_date: { connectionId, date } },
      create: { businessId, connectionId, date, followers: r.followers, followerDelta: prev ? r.followers - prev.followers : 0, reach: r.reach ?? 0, impressions: r.impressions ?? 0, profileViews: r.profileViews ?? 0, websiteClicks: r.websiteClicks ?? 0 },
      update: { followers: r.followers, followerDelta: prev ? r.followers - prev.followers : 0, reach: r.reach ?? 0, impressions: r.impressions ?? 0, profileViews: r.profileViews ?? 0, websiteClicks: r.websiteClicks ?? 0 },
    });
  }
  await prisma.socialConnection.update({ where: { id: c.id }, data: { lastSyncedAt: new Date() } });
  return rows.length;
}

/** 6-hourly cron: refresh metrics of content published in the last 30 days + account metrics, then learn. */
export async function collectAll() {
  const since = new Date(Date.now() - 30 * 86400_000);
  const items = await prisma.contentItem.findMany({ where: { status: "PUBLISHED", publishedAt: { gte: since }, business: { autoAnalyze: true, deletedAt: null } }, select: { id: true, businessId: true }, take: 5000 });
  for (const i of items) await dispatch("analytics.fetchContent", { businessId: i.businessId, contentItemId: i.id });
  const conns = await prisma.socialConnection.findMany({ where: { status: "CONNECTED", business: { deletedAt: null } }, select: { id: true, businessId: true } });
  for (const c of conns) await dispatch("analytics.fetchAccount", { businessId: c.businessId, connectionId: c.id });
  const businesses = [...new Set(items.map((i) => i.businessId))];
  for (const b of businesses) await dispatch("analytics.learn", { businessId: b }, { delayMs: 15 * 60_000 });
  return { items: items.length, connections: conns.length };
}

// ───────────── Summary for dashboards ─────────────

interface ItemPerf {
  id: string;
  type: ContentType;
  title: string | null;
  goal: string | null;
  publishedAt: Date;
  views: number;
  reach: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  clicks: number;
  engagementRate: number;
}

async function latestPerformance(businessId: string, from: Date, to: Date): Promise<ItemPerf[]> {
  const items = await prisma.contentItem.findMany({
    where: { businessId, status: "PUBLISHED", publishedAt: { gte: from, lt: to } },
    include: { metrics: { orderBy: { capturedAt: "desc" }, take: 1 } },
  });
  return items.map((i) => {
    const m = i.metrics[0];
    return {
      id: i.id, type: i.type, title: i.title, goal: i.goal, publishedAt: i.publishedAt!,
      views: m?.views ?? 0, reach: m?.reach ?? 0, likes: m?.likes ?? 0, comments: m?.comments ?? 0, shares: m?.shares ?? 0, saves: m?.saves ?? 0, clicks: m?.clicks ?? 0, engagementRate: m?.engagementRate ?? 0,
    };
  });
}

function totals(rows: ItemPerf[]) {
  const sum = (k: keyof ItemPerf) => rows.reduce((a, r) => a + (r[k] as number), 0);
  const reach = sum("reach");
  const interactions = sum("likes") + sum("comments") + sum("shares") + sum("saves");
  return { posts: rows.length, views: sum("views"), reach, likes: sum("likes"), comments: sum("comments"), shares: sum("shares"), saves: sum("saves"), clicks: sum("clicks"), engagementRate: reach ? interactions / reach : 0 };
}

export async function analyticsSummary(businessId: string, days = 30) {
  const business = await prisma.business.findUniqueOrThrow({ where: { id: businessId } });
  const to = new Date();
  const from = new Date(to.getTime() - days * 86400_000);
  const prevFrom = new Date(from.getTime() - days * 86400_000);
  const [current, previous, account, insights] = await Promise.all([
    latestPerformance(businessId, from, to),
    latestPerformance(businessId, prevFrom, from),
    prisma.accountAnalytics.findMany({ where: { businessId, date: { gte: prevFrom } }, orderBy: { date: "asc" } }),
    prisma.performanceInsight.findMany({ where: { businessId, isActive: true, isDismissed: false }, orderBy: [{ confidence: "desc" }, { createdAt: "desc" }], take: 6 }),
  ]);
  const cur = totals(current);
  const prev = totals(previous);
  const followersNow = account.at(-1)?.followers ?? 0;
  const followersThen = account.find((a) => a.date >= from)?.followers ?? followersNow;

  // Daily series (content metrics by publish date + account reach/followers)
  const series = new Map<string, { date: string; reach: number; views: number; engagement: number; followers: number }>();
  for (let d = new Date(from); d <= to; d = new Date(d.getTime() + 86400_000)) {
    const k = d.toISOString().slice(0, 10);
    series.set(k, { date: k, reach: 0, views: 0, engagement: 0, followers: 0 });
  }
  for (const r of current) {
    const s = series.get(r.publishedAt.toISOString().slice(0, 10));
    if (s) {
      s.reach += r.reach;
      s.views += r.views;
      s.engagement += r.likes + r.comments + r.shares + r.saves;
    }
  }
  for (const a of account) {
    const s = series.get(a.date.toISOString().slice(0, 10));
    if (s) {
      s.followers = a.followers;
      s.reach = Math.max(s.reach, a.reach);
    }
  }

  const byType = (["POST", "CAROUSEL", "REEL", "STORY"] as ContentType[]).map((t) => {
    const rows = current.filter((r) => r.type === t);
    const tt = totals(rows);
    return { type: t, count: rows.length, avgReach: rows.length ? Math.round(tt.reach / rows.length) : 0, avgViews: rows.length ? Math.round(tt.views / rows.length) : 0, engagementRate: tt.engagementRate };
  }).filter((x) => x.count > 0);

  const hours = new Map<number, { count: number; er: number }>();
  for (const r of current) {
    const h = localHour(r.publishedAt, business.timezone);
    const v = hours.get(h) ?? { count: 0, er: 0 };
    v.count++;
    v.er += r.engagementRate;
    hours.set(h, v);
  }
  const topHours = [...hours.entries()].map(([hour, v]) => ({ hour, engagementRate: v.er / v.count, count: v.count })).sort((a, b) => b.engagementRate - a.engagementRate).slice(0, 3);
  const sorted = [...current].sort((a, b) => b.engagementRate * Math.log10(b.reach + 10) - a.engagementRate * Math.log10(a.reach + 10));

  // No previous data → no comparison (undefined), rather than a misleading "+100%".
  const change = (a: number, b: number) => (b ? (a - b) / b : undefined);
  return {
    range: { from, to, days },
    totals: { ...cur, followers: followersNow, followerGrowth: followersNow - followersThen },
    previous: prev,
    change: { reach: change(cur.reach, prev.reach), views: change(cur.views, prev.views), engagementRate: change(cur.engagementRate, prev.engagementRate), posts: change(cur.posts, prev.posts) },
    series: [...series.values()],
    byType,
    topHours,
    bestPosts: sorted.filter((r) => r.type !== "REEL").slice(0, 3),
    bestReels: sorted.filter((r) => r.type === "REEL").slice(0, 3),
    worst: sorted.slice(-2).reverse(),
    insights,
    hasData: current.length > 0 || account.length > 0,
  };
}

// ───────────── Learning ─────────────

interface Finding {
  scope: InsightScope;
  key: string;
  title: Record<Locale, string>;
  detail: Record<Locale, string>;
  confidence: number;
  evidence: Record<string, unknown>;
}

const TYPE_NAME: Record<string, Record<Locale, string>> = {
  REEL: { he: "Reels", en: "Reels", ar: "الريلز" },
  POST: { he: "פוסטים", en: "Posts", ar: "المنشورات" },
  CAROUSEL: { he: "קרוסלות", en: "Carousels", ar: "الكاروسيل" },
  STORY: { he: "סטוריז", en: "Stories", ar: "الستوريز" },
};
const SLOT_NAME: Record<string, Record<Locale, string>> = {
  morning: { he: "בבוקר", en: "in the morning", ar: "صباحًا" },
  noon: { he: "בצהריים", en: "at midday", ar: "ظهرًا" },
  evening: { he: "בערב", en: "in the evening", ar: "مساءً" },
  night: { he: "בלילה", en: "at night", ar: "ليلًا" },
};
const GOAL_NAME: Record<string, Record<Locale, string>> = {
  EDUCATIONAL: { he: "תוכן חינוכי", en: "Educational content", ar: "المحتوى التعليمي" },
  PROMOTE_PRODUCT: { he: "תוכן מוצר", en: "Product content", ar: "محتوى المنتجات" },
  TESTIMONIAL: { he: "סיפורי לקוחות", en: "Customer stories", ar: "قصص الزبائن" },
  BEHIND_THE_SCENES: { he: "מאחורי הקלעים", en: "Behind-the-scenes content", ar: "محتوى خلف الكواليس" },
  OFFER: { he: "מבצעים", en: "Offers", ar: "العروض" },
  BRAND_AWARENESS: { he: "תוכן מיתוגי", en: "Brand content", ar: "محتوى العلامة" },
  ENGAGEMENT: { he: "תוכן אינטראקטיבי", en: "Interactive content", ar: "المحتوى التفاعلي" },
  EVENT: { he: "אירועים", en: "Events", ar: "الفعاليات" },
  OTHER: { he: "תוכן כללי", en: "General content", ar: "محتوى عام" },
};

function slotOf(h: number) {
  return h < 11 ? "morning" : h < 16 ? "noon" : h < 22 ? "evening" : "night";
}

function compareGroups<K extends string>(rows: ItemPerf[], keyOf: (r: ItemPerf) => K | null, metric: (r: ItemPerf) => number, minSize = 2) {
  const groups = new Map<K, number[]>();
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), metric(r)]);
  }
  const avg = [...groups.entries()].filter(([, v]) => v.length >= minSize).map(([k, v]) => ({ key: k, avg: v.reduce((a, b) => a + b, 0) / v.length, n: v.length }));
  if (avg.length < 2) return null;
  avg.sort((a, b) => b.avg - a.avg);
  const best = avg[0]!;
  const restAvg = avg.slice(1).reduce((a, b) => a + b.avg * b.n, 0) / avg.slice(1).reduce((a, b) => a + b.n, 0);
  if (!restAvg || best.avg / restAvg < 1.25) return null;
  return { best, ratio: best.avg / restAvg, groups: avg };
}

export async function learnInsights(businessId: string) {
  const business = await prisma.business.findUniqueOrThrow({ where: { id: businessId } });
  const rows = await latestPerformance(businessId, new Date(Date.now() - 90 * 86400_000), new Date());
  if (rows.length < 4) return { created: 0 };
  const findings: Finding[] = [];
  const pct = (r: number) => Math.round((r - 1) * 100);

  const byType = compareGroups(rows, (r) => (r.type === "CAROUSEL" ? "POST" : r.type), (r) => r.reach || r.views);
  if (byType) {
    const t = byType.best.key;
    findings.push({
      scope: "CONTENT_TYPE", key: `type:${t}`, confidence: Math.min(0.9, 0.4 + byType.best.n * 0.05),
      title: { he: `לקהל שלכם ${TYPE_NAME[t]!.he} עובדים הכי טוב`, en: `Your audience reacts best to ${TYPE_NAME[t]!.en}`, ar: `جمهورك يتفاعل أكثر مع ${TYPE_NAME[t]!.ar}` },
      detail: {
        he: `${TYPE_NAME[t]!.he} הגיעו בממוצע ל-${pct(byType.ratio)}% יותר אנשים משאר סוגי התוכן.`,
        en: `${TYPE_NAME[t]!.en} reached ${pct(byType.ratio)}% more people on average than other formats.`,
        ar: `${TYPE_NAME[t]!.ar} وصلت في المتوسط إلى ${pct(byType.ratio)}% أشخاص أكثر من باقي الصيغ.`,
      },
      evidence: byType,
    });
  }

  const byTime = compareGroups(rows, (r) => slotOf(localHour(r.publishedAt, business.timezone)), (r) => r.engagementRate);
  if (byTime) {
    const s = byTime.best.key;
    const best = rows.filter((r) => slotOf(localHour(r.publishedAt, business.timezone)) === s).map((r) => localHour(r.publishedAt, business.timezone));
    const hour = best.sort((a, b) => best.filter((x) => x === b).length - best.filter((x) => x === a).length)[0] ?? 19;
    findings.push({
      scope: "POSTING_TIME", key: `time:${s}`, confidence: Math.min(0.85, 0.35 + byTime.best.n * 0.05),
      title: { he: `פרסומים ${SLOT_NAME[s]!.he} מקבלים יותר מעורבות`, en: `Posts published ${SLOT_NAME[s]!.en} get more engagement`, ar: `المنشورات ${SLOT_NAME[s]!.ar} تحصل على تفاعل أكبر` },
      detail: {
        he: `מעורבות גבוהה ב-${pct(byTime.ratio)}%. נסו לפרסם סביב ${hour}:00.`,
        en: `${pct(byTime.ratio)}% higher engagement. Try publishing around ${hour}:00.`,
        ar: `تفاعل أعلى بنسبة ${pct(byTime.ratio)}%. جرّب النشر حوالي الساعة ${hour}:00.`,
      },
      evidence: { ...byTime, suggestedHour: hour },
    });
  }

  const byGoal = compareGroups(rows, (r) => r.goal, (r) => (r.saves + r.shares) / Math.max(1, r.reach));
  if (byGoal) {
    const g = byGoal.best.key;
    findings.push({
      scope: "TOPIC", key: `goal:${g}`, confidence: Math.min(0.8, 0.35 + byGoal.best.n * 0.05),
      title: { he: `${GOAL_NAME[g]?.he ?? g} מקבל הכי הרבה שמירות ושיתופים`, en: `${GOAL_NAME[g]?.en ?? g} gets the most saves & shares`, ar: `${GOAL_NAME[g]?.ar ?? g} يحصل على أكبر عدد من الحفظ والمشاركة` },
      detail: {
        he: `פי ${byGoal.ratio.toFixed(1)} שמירות ושיתופים ביחס לשאר התוכן. כדאי להגדיל את החלק שלו בתמהיל.`,
        en: `${byGoal.ratio.toFixed(1)}× the saves and shares of other content. Worth increasing its share of the mix.`,
        ar: `${byGoal.ratio.toFixed(1)}× من الحفظ والمشاركة مقارنة بباقي المحتوى. يستحق زيادة حصته.`,
      },
      evidence: byGoal,
    });
  }

  const byDay = compareGroups(rows, (r) => String(localWeekday(r.publishedAt, business.timezone)), (r) => r.engagementRate);
  if (byDay) {
    const names: Record<Locale, string[]> = {
      he: ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"],
      en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      ar: ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
    };
    const d = Number(byDay.best.key);
    findings.push({
      scope: "POSTING_TIME", key: `day:${d}`, confidence: Math.min(0.75, 0.3 + byDay.best.n * 0.05),
      title: { he: `יום ${names.he[d]} הוא היום החזק שלכם`, en: `${names.en[d]} is your strongest day`, ar: `يوم ${names.ar[d]} هو أقوى أيامك` },
      detail: { he: `מעורבות גבוהה ב-${pct(byDay.ratio)}% מהממוצע.`, en: `${pct(byDay.ratio)}% above-average engagement.`, ar: `تفاعل أعلى من المتوسط بنسبة ${pct(byDay.ratio)}%.` },
      evidence: byDay,
    });
  }

  const owner = await prisma.teamMember.findFirst({ where: { businessId, role: "OWNER" }, include: { user: true } });
  const locale: Locale = owner?.user.locale ?? "he";
  let created = 0;
  for (const f of findings) {
    const existing = await prisma.performanceInsight.findFirst({ where: { businessId, isActive: true, evidence: { path: ["key"], equals: f.key } } });
    if (existing) {
      await prisma.performanceInsight.update({ where: { id: existing.id }, data: { confidence: f.confidence, detail: f.detail[locale], evidence: { ...f.evidence, key: f.key } as Prisma.InputJsonValue } });
      continue;
    }
    // Replace older insights of the same scope+key family.
    await prisma.performanceInsight.updateMany({ where: { businessId, scope: f.scope, isActive: true, evidence: { path: ["key"], string_starts_with: f.key.split(":")[0]! } }, data: { isActive: false } });
    await prisma.performanceInsight.create({ data: { businessId, scope: f.scope, title: f.title[locale], detail: f.detail[locale], confidence: f.confidence, evidence: { ...f.evidence, key: f.key, i18n: { title: f.title, detail: f.detail } } as Prisma.InputJsonValue } });
    created++;
  }
  if (created) {
    const top = findings[0]!;
    await notify({ businessId, type: "NEW_INSIGHT", audience: "owners", link: "/app/analytics", vars: { title: top.title[locale] }, localizedVars: { he: { title: top.title.he }, en: { title: top.title.en }, ar: { title: top.title.ar } } });
  }
  return { created };
}

// ───────────── Monthly report ─────────────

const ReportSchema = z.object({
  summary: z.string(),
  whatWorked: z.array(z.string()),
  whatDidnt: z.array(z.string()),
  recommendations: z.array(z.string()),
  nextMonthFocus: z.array(z.string()),
  contentMixChange: z.string().describe('e.g. "Increase Reels of type X from 4 to 6"'),
});

export async function generateMonthlyReport(businessId: string, month: string) {
  const { start, end } = monthRange(month);
  const brain = await loadBrandBrain(businessId);
  const rows = await latestPerformance(businessId, start, end);
  const t = totals(rows);
  const prevRange = monthRange(`${start.getUTCMonth() === 0 ? start.getUTCFullYear() - 1 : start.getUTCFullYear()}-${String(start.getUTCMonth() === 0 ? 12 : start.getUTCMonth()).padStart(2, "0")}`);
  const prev = totals(await latestPerformance(businessId, prevRange.start, prevRange.end));
  const sorted = [...rows].sort((a, b) => b.engagementRate - a.engagementRate);
  const account = await prisma.accountAnalytics.findMany({ where: { businessId, date: { gte: start, lt: end } }, orderBy: { date: "asc" } });
  const followerGrowth = account.length ? account.at(-1)!.followers - account[0]!.followers : 0;
  const insights = await prisma.performanceInsight.findMany({ where: { businessId, isActive: true }, take: 6 });

  const { data } = await generateJson(
    { businessId, agent: "ANALYTICS", operation: "report.monthly", credit: { op: "text.report" } },
    {
      system: agentSystemPrompt("Analytics Agent", brain, "- Base every statement on the numbers given. No promises about future results."),
      prompt: `Write the monthly Instagram performance report for ${month}.
Totals: ${JSON.stringify(t)}. Previous month: ${JSON.stringify(prev)}. Follower growth: ${followerGrowth}.
Content (best first): ${JSON.stringify(sorted.slice(0, 12).map((r) => ({ type: r.type, title: r.title, goal: r.goal, reach: r.reach, views: r.views, er: Number(r.engagementRate.toFixed(3)), saves: r.saves })))}.
Learned insights: ${insights.map((i) => i.title).join("; ")}.
Give recommendations and a concrete focus for ${nextMonthKey(month)}.`,
      schema: ReportSchema,
      schemaName: "monthly_report",
    },
    () => {
      const best = sorted[0];
      const reelsBetter = rows.filter((r) => r.type === "REEL").reduce((a, r) => a + r.reach, 0) / Math.max(1, rows.filter((r) => r.type === "REEL").length) > t.reach / Math.max(1, rows.length);
      return pick(brain.locale, {
        he: {
          summary: `ב-${month} פרסמנו ${t.posts} תכנים שהגיעו ל-${t.reach.toLocaleString("he-IL")} אנשים, עם מעורבות של ${(t.engagementRate * 100).toFixed(1)}%. ${followerGrowth >= 0 ? `נוספו ${followerGrowth} עוקבים.` : ""}`,
          whatWorked: best ? [`"${best.title}" היה התוכן החזק ביותר החודש`, ...insights.slice(0, 2).map((i) => i.title)] : ["עוד אין מספיק נתונים"],
          whatDidnt: sorted.length > 2 ? [`"${sorted.at(-1)!.title}" קיבל פחות חשיפה מהממוצע`] : [],
          recommendations: ["להמשיך עם Hooks קצרים בשנייה הראשונה", "לשלב יותר פנים אמיתיות בתוכן", "לפרסם בזמנים שבהם הקהל הכי פעיל"],
          nextMonthFocus: ["Reels מאחורי הקלעים", "סיפורי לקוחות", "מבצע ממוקד אחד"],
          contentMixChange: reelsBetter ? "בחודש הבא אנחנו ממליצים להגדיל את כמות ה-Reels" : "בחודש הבא אנחנו ממליצים להגדיל את כמות הקרוסלות החינוכיות",
        },
        en: {
          summary: `In ${month} we published ${t.posts} pieces that reached ${t.reach.toLocaleString("en")} people at ${(t.engagementRate * 100).toFixed(1)}% engagement. ${followerGrowth >= 0 ? `+${followerGrowth} followers.` : ""}`,
          whatWorked: best ? [`"${best.title}" was the strongest piece this month`, ...insights.slice(0, 2).map((i) => i.title)] : ["Not enough data yet"],
          whatDidnt: sorted.length > 2 ? [`"${sorted.at(-1)!.title}" reached fewer people than average`] : [],
          recommendations: ["Keep hooks short in the first second", "Feature more real faces", "Publish when your audience is most active"],
          nextMonthFocus: ["Behind-the-scenes Reels", "Customer stories", "One focused offer"],
          contentMixChange: reelsBetter ? "Next month we recommend increasing the number of Reels" : "Next month we recommend more educational carousels",
        },
        ar: {
          summary: `في ${month} نشرنا ${t.posts} محتوى وصل إلى ${t.reach.toLocaleString("ar-u-nu-latn")} شخص بتفاعل ${(t.engagementRate * 100).toFixed(1)}%. ${followerGrowth >= 0 ? `+${followerGrowth} متابع.` : ""}`,
          whatWorked: best ? [`"${best.title}" كان الأقوى هذا الشهر`, ...insights.slice(0, 2).map((i) => i.title)] : ["لا توجد بيانات كافية بعد"],
          whatDidnt: sorted.length > 2 ? [`"${sorted.at(-1)!.title}" وصل لعدد أقل من المتوسط`] : [],
          recommendations: ["خطافات قصيرة في الثانية الأولى", "إظهار وجوه حقيقية أكثر", "النشر في أوقات نشاط الجمهور"],
          nextMonthFocus: ["ريلز خلف الكواليس", "قصص الزبائن", "عرض واحد مركّز"],
          contentMixChange: reelsBetter ? "نوصي الشهر القادم بزيادة عدد الريلز" : "نوصي الشهر القادم بمزيد من الكاروسيل التعليمي",
        },
      });
    },
  );

  const report = await prisma.monthlyReport.upsert({
    where: { businessId_month: { businessId, month } },
    create: {
      businessId, month, summary: data.summary,
      metrics: { ...t, followerGrowth, previous: prev } as Prisma.InputJsonValue,
      bestContent: sorted.slice(0, 3) as unknown as Prisma.InputJsonValue,
      worstContent: sorted.slice(-2) as unknown as Prisma.InputJsonValue,
      recommendations: { whatWorked: data.whatWorked, whatDidnt: data.whatDidnt, recommendations: data.recommendations } as Prisma.InputJsonValue,
      nextMonthPlan: { focus: data.nextMonthFocus, contentMixChange: data.contentMixChange } as Prisma.InputJsonValue,
    },
    update: {
      summary: data.summary, metrics: { ...t, followerGrowth, previous: prev } as Prisma.InputJsonValue,
      bestContent: sorted.slice(0, 3) as unknown as Prisma.InputJsonValue, worstContent: sorted.slice(-2) as unknown as Prisma.InputJsonValue,
      recommendations: { whatWorked: data.whatWorked, whatDidnt: data.whatDidnt, recommendations: data.recommendations } as Prisma.InputJsonValue,
      nextMonthPlan: { focus: data.nextMonthFocus, contentMixChange: data.contentMixChange } as Prisma.InputJsonValue,
    },
  });
  await prewarmTranslations(businessId, { reportMonth: month });
  await notify({ businessId, type: "MONTHLY_REPORT_READY", audience: "owners", link: `/app/analytics/reports/${month}`, vars: { month } });
  log.info("report.generated", { businessId, month });
  return report;
}

export function assertMonth(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new AppError("VALIDATION", "Invalid month");
}
