/**
 * Plan limit keys and credit pricing. Actual values live in the DB (Plan / PlanLimit) and are editable
 * from the Admin Panel; the defaults here are only used by the seed script.
 */

export const LIMIT_KEYS = [
  "posts_per_month",
  "reels_per_month",
  "stories_per_month",
  "ai_images",
  "ai_videos",
  "brand_accounts",
  "social_accounts",
  "team_members",
  "storage_mb",
  "analytics_level", // 0 basic, 1 advanced, 2 full
  "feature.competitor_research",
  "feature.trend_research",
  "feature.whatsapp_approval",
  "feature.priority_generation",
  "feature.stories",
  "feature.advanced_strategy",
] as const;

export type LimitKey = (typeof LIMIT_KEYS)[number];
export type PlanLimits = Partial<Record<LimitKey, number>>;

export const UNLIMITED = -1;

export function isWithinLimit(limit: number | undefined, used: number, adding = 1): boolean {
  if (limit === undefined) return false;
  if (limit === UNLIMITED) return true;
  return used + adding <= limit;
}

export function hasFeature(limits: PlanLimits, key: Extract<LimitKey, `feature.${string}`>): boolean {
  return (limits[key] ?? 0) > 0;
}

/** Credit cost per operation. Video costs much more than text. */
export const CREDIT_COSTS = {
  "text.caption": { type: "GENERATION", amount: 1 },
  "text.revision": { type: "GENERATION", amount: 1 },
  "text.strategy": { type: "GENERATION", amount: 5 },
  "text.calendar": { type: "GENERATION", amount: 5 },
  "text.research": { type: "GENERATION", amount: 3 },
  "text.report": { type: "GENERATION", amount: 3 },
  "text.assistant": { type: "GENERATION", amount: 1 },
  "image.generate": { type: "IMAGE", amount: 1 },
  "video.second": { type: "VIDEO", amount: 1 }, // per second of generated video
  "video.presenter": { type: "VIDEO", amount: 15 },
  "voice.generate": { type: "GENERATION", amount: 2 },
} as const satisfies Record<string, { type: "GENERATION" | "IMAGE" | "VIDEO"; amount: number }>;

export type CreditOperation = keyof typeof CREDIT_COSTS;

export interface DefaultPlan {
  key: string;
  name: { he: string; en: string; ar: string };
  monthlyPrice: number; // agorot
  yearlyPrice: number;
  isPopular?: boolean;
  credits: { generation: number; image: number; video: number };
  limits: PlanLimits;
  features: { he: string; en: string; ar: string }[];
}

const f = (he: string, en: string, ar: string) => ({ he, en, ar });

export const DEFAULT_PLANS: DefaultPlan[] = [
  {
    key: "basic",
    name: { he: "Basic", en: "Basic", ar: "Basic" },
    monthlyPrice: 99900,
    yearlyPrice: 1098900, // 11 × monthly (1 month free)
    credits: { generation: 150, image: 20, video: 90 }, // 3 Reels × 30 s
    limits: {
      posts_per_month: 6, reels_per_month: 3, stories_per_month: 0, ai_images: 20, ai_videos: 3,
      brand_accounts: 1, social_accounts: 1, team_members: 1, storage_mb: 2048, analytics_level: 0,
      "feature.competitor_research": 0, "feature.trend_research": 0, "feature.whatsapp_approval": 0,
      "feature.priority_generation": 0, "feature.stories": 0, "feature.advanced_strategy": 0,
    },
    features: [
      f("6 פוסטים בחודש", "6 posts / month", "6 منشورات شهريًا"),
      f("3 Reels בחודש (עד 30 שניות)", "3 Reels / month (up to 30 s)", "3 ريلز شهريًا (حتى 30 ثانية)"),
      f("לוח תוכן חודשי", "Content calendar", "تقويم محتوى شهري"),
      f("תזמון ופרסום לאינסטגרם", "Instagram scheduling", "جدولة النشر على إنستغرام"),
      f("אנליטיקס בסיסי", "Basic analytics", "تحليلات أساسية"),
    ],
  },
  {
    key: "growth",
    name: { he: "Growth", en: "Growth", ar: "Growth" },
    monthlyPrice: 149900,
    yearlyPrice: 1648900, // 11 × monthly
    isPopular: true,
    credits: { generation: 400, image: 50, video: 180 }, // 6 Reels × 30 s
    limits: {
      posts_per_month: 12, reels_per_month: 6, stories_per_month: 0, ai_images: 50, ai_videos: 6,
      brand_accounts: 1, social_accounts: 2, team_members: 3, storage_mb: 10240, analytics_level: 1,
      "feature.competitor_research": 1, "feature.trend_research": 0, "feature.whatsapp_approval": 0,
      "feature.priority_generation": 0, "feature.stories": 0, "feature.advanced_strategy": 1,
    },
    features: [
      f("12 פוסטים בחודש", "12 posts / month", "12 منشورًا شهريًا"),
      f("6 Reels בחודש (עד 30 שניות)", "6 Reels / month (up to 30 s)", "6 ريلز شهريًا (حتى 30 ثانية)"),
      f("אסטרטגיית AI מתקדמת", "Advanced AI strategy", "استراتيجية ذكاء اصطناعي متقدمة"),
      f("מחקר מתחרים", "Competitor research", "تحليل المنافسين"),
      f("אנליטיקס מתקדם", "Advanced analytics", "تحليلات متقدمة"),
    ],
  },
  {
    key: "pro",
    name: { he: "Pro", en: "Pro", ar: "Pro" },
    monthlyPrice: 249900,
    yearlyPrice: 2748900, // 11 × monthly
    credits: { generation: 1000, image: 120, video: 300 }, // 10 Reels × 30 s
    limits: {
      posts_per_month: 16, reels_per_month: 10, stories_per_month: 20, ai_images: 120, ai_videos: 10,
      brand_accounts: 1, social_accounts: 4, team_members: 10, storage_mb: 51200, analytics_level: 2,
      "feature.competitor_research": 1, "feature.trend_research": 1, "feature.whatsapp_approval": 1,
      "feature.priority_generation": 1, "feature.stories": 1, "feature.advanced_strategy": 1,
    },
    features: [
      f("16 פוסטים + 10 Reels בחודש (עד 30 שניות)", "16 posts + 10 Reels / month (up to 30 s)", "16 منشورًا + 10 ريلز شهريًا (حتى 30 ثانية)"),
      f("Stories", "Stories", "ستوريز"),
      f("מחקר טרנדים ומתחרים", "Trend & competitor research", "أبحاث الترندات والمنافسين"),
      f("אישור תוכן בוואטסאפ", "WhatsApp approval", "الموافقة عبر واتساب"),
      f("עדיפות ביצירה", "Priority generation", "أولوية في الإنشاء"),
    ],
  },
];
