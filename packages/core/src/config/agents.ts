/**
 * The "AI Marketing Team" — presentation metadata for each agent (landing page + in-app team page).
 * `icon` is a lucide-react icon name. Text is localized.
 */
export type AgentKey =
  | "BUSINESS_RESEARCH"
  | "TREND_RESEARCH"
  | "COMPETITOR_RESEARCH"
  | "MARKETING_STRATEGIST"
  | "CONTENT_CALENDAR"
  | "COPYWRITER"
  | "IMAGE_CREATOR"
  | "REEL_CREATOR"
  | "SOCIAL_MEDIA_MANAGER"
  | "ANALYTICS"
  | "BRAND_MANAGER";

type T = { he: string; en: string; ar: string };

export interface AgentInfo {
  key: AgentKey;
  icon: string;
  color: string;
  title: T;
  description: T;
  /** Shown while the agent is working ("Researching your business..."). */
  working: T;
  /** Plan feature required, if any. */
  requires?: "feature.competitor_research" | "feature.trend_research";
}

export const AGENTS: AgentInfo[] = [
  {
    key: "BUSINESS_RESEARCH", icon: "ScanSearch", color: "#0EA5E9",
    title: { he: "חוקר העסק", en: "Business Researcher", ar: "باحث الأعمال" },
    description: {
      he: "לומד לעומק את העסק, המוצרים, הקהל, העונות וה-USP שלך.",
      en: "Deeply learns your business, products, audience, seasons and USP.",
      ar: "يتعرّف بعمق على عملك ومنتجاتك وجمهورك ومواسمك ونقاط تميّزك.",
    },
    working: { he: "חוקר את העסק שלך...", en: "Researching your business...", ar: "نبحث في عملك..." },
  },
  {
    key: "TREND_RESEARCH", icon: "TrendingUp", color: "#F59E0B", requires: "feature.trend_research",
    title: { he: "חוקר טרנדים", en: "Trend Researcher", ar: "باحث الترندات" },
    description: {
      he: "מאתר טרנדים, אירועים עונתיים, חגים ופורמטים חמים שמתאימים לעסק.",
      en: "Finds trends, seasonal events, holidays and hot formats that fit you.",
      ar: "يرصد الترندات والمناسبات والأعياد والصيغ الرائجة المناسبة لك.",
    },
    working: { he: "בודק מה חם עכשיו...", en: "Checking what's trending...", ar: "نتحقق مما هو رائج..." },
  },
  {
    key: "COMPETITOR_RESEARCH", icon: "Binoculars", color: "#64748B", requires: "feature.competitor_research",
    title: { he: "חוקר מתחרים", en: "Competitor Researcher", ar: "باحث المنافسين" },
    description: {
      he: "לומד אילו Hooks, מבצעים ופורמטים עובדים בתחום — בלי להעתיק.",
      en: "Learns which hooks, offers and formats work in your niche — never copies.",
      ar: "يتعلّم ما ينجح في مجالك من خطافات وعروض وصيغ — دون نسخ.",
    },
    working: { he: "מנתח את המתחרים...", en: "Analyzing competitors...", ar: "نحلل المنافسين..." },
  },
  {
    key: "MARKETING_STRATEGIST", icon: "Target", color: "#6D4AFF",
    title: { he: "אסטרטג שיווק", en: "Marketing Strategist", ar: "استراتيجي التسويق" },
    description: {
      he: "בונה אסטרטגיה חודשית: מטרות, עמודי תוכן, קמפיינים ותמהיל תוכן.",
      en: "Builds a monthly strategy: goals, content pillars, campaigns and content mix.",
      ar: "يبني استراتيجية شهرية: أهداف، محاور محتوى، حملات ومزيج محتوى.",
    },
    working: { he: "בונה את האסטרטגיה שלך...", en: "Building your strategy...", ar: "نبني استراتيجيتك..." },
  },
  {
    key: "CONTENT_CALENDAR", icon: "CalendarDays", color: "#10B981",
    title: { he: "מתכנן תוכן", en: "Content Planner", ar: "مخطط المحتوى" },
    description: {
      he: "הופך את האסטרטגיה ללוח תוכן חודשי עם ימים ושעות מומלצים.",
      en: "Turns strategy into a monthly calendar with recommended days and times.",
      ar: "يحوّل الاستراتيجية إلى تقويم شهري بأيام وأوقات مقترحة.",
    },
    working: { he: "מתכנן את לוח התוכן...", en: "Planning your calendar...", ar: "نخطط تقويمك..." },
  },
  {
    key: "COPYWRITER", icon: "PenLine", color: "#EC4899",
    title: { he: "קופירייטר", en: "Copywriter", ar: "كاتب المحتوى" },
    description: {
      he: "כותב Hooks, כיתובים, CTA, האשטגים ותסריטים בקול של המותג שלך.",
      en: "Writes hooks, captions, CTAs, hashtags and scripts in your brand voice.",
      ar: "يكتب الخطافات والنصوص ودعوات الإجراء والوسوم والسيناريوهات بصوت علامتك.",
    },
    working: { he: "כותב את הכיתוב...", en: "Writing your caption...", ar: "نكتب النص..." },
  },
  {
    key: "IMAGE_CREATOR", icon: "Palette", color: "#8B5CF6",
    title: { he: "מעצב", en: "Designer", ar: "المصمم" },
    description: {
      he: "יוצר ויז'ואלים עם הלוגו, הצבעים והמוצרים שלך — עקבי למותג.",
      en: "Creates on-brand visuals with your logo, colors and products.",
      ar: "يصمم صورًا متسقة مع علامتك بشعارك وألوانك ومنتجاتك.",
    },
    working: { he: "מעצב את הוויז'ואל...", en: "Designing your visual...", ar: "نصمم الصورة..." },
  },
  {
    key: "REEL_CREATOR", icon: "Clapperboard", color: "#EF4444",
    title: { he: "יוצר Reels", en: "Reel Creator", ar: "صانع الريلز" },
    description: {
      he: "משלב סרטונים, תמונות, קריינות, כתוביות ומוזיקה ל-Reel מוכן.",
      en: "Combines clips, images, voice-over, subtitles and music into a ready Reel.",
      ar: "يدمج المقاطع والصور والتعليق الصوتي والترجمة والموسيقى في ريل جاهز.",
    },
    working: { he: "יוצר את ה-Reel שלך...", en: "Creating your Reel...", ar: "نصنع الريل..." },
  },
  {
    key: "SOCIAL_MEDIA_MANAGER", icon: "Send", color: "#3B82F6",
    title: { he: "מנהל סושיאל", en: "Social Media Manager", ar: "مدير التواصل الاجتماعي" },
    description: {
      he: "מנהל אישורים, תזמון ופרסום — ומטפל בתקלות פרסום אוטומטית.",
      en: "Handles approvals, scheduling and publishing — and recovers from failures.",
      ar: "يدير الموافقات والجدولة والنشر — ويعالج الأعطال تلقائيًا.",
    },
    working: { he: "מכין את התוכן לאישור...", en: "Preparing content for approval...", ar: "نجهّز المحتوى للموافقة..." },
  },
  {
    key: "ANALYTICS", icon: "ChartNoAxesCombined", color: "#14B8A6",
    title: { he: "אנליסט", en: "Analytics Agent", ar: "محلل البيانات" },
    description: {
      he: "מודד כל פרסום ומגלה מה באמת עובד אצל הקהל שלך.",
      en: "Measures every post and discovers what really works with your audience.",
      ar: "يقيس كل منشور ويكتشف ما ينجح فعلًا مع جمهورك.",
    },
    working: { he: "מנתח את התוצאות...", en: "Analyzing results...", ar: "نحلل النتائج..." },
  },
  {
    key: "BRAND_MANAGER", icon: "Gem", color: "#D97706",
    title: { he: "מנהל מותג", en: "Brand Manager", ar: "مدير العلامة" },
    description: {
      he: "שומר על ה-Brand Brain ומוודא שכל תוכן נשמע ונראה כמוך.",
      en: "Guards your Brand Brain so every piece looks and sounds like you.",
      ar: "يحافظ على «عقل العلامة» لضمان أن كل محتوى يشبهك.",
    },
    working: { he: "בודק התאמה למותג...", en: "Checking brand match...", ar: "نتحقق من التوافق مع العلامة..." },
  },
];
