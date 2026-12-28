import { AppError } from "@marketmind/core";
import { prisma, type Business, type BusinessProfile, type Locale } from "@marketmind/db";
import { playbookContext } from "./playbooks";

/**
 * Brand Brain: everything the AI knows about a business, compiled into one context block that is
 * prepended (as a cached system prompt) to every agent call. This is what makes output consistent
 * across months and agents.
 */
export interface BrandBrain {
  business: Business;
  profile: BusinessProfile | null;
  locale: Locale;
  products: { name: string; description?: string; price?: string }[];
  services: { name: string; description?: string; price?: string }[];
  offers: { title: string; details?: string; until?: string }[];
  insights: { scope: string; title: string; detail: string | null }[];
  recentTopics: string[];
  logoMediaId: string | null;
}

type Named = { name?: string; title?: string; description?: string; details?: string; price?: string | number; until?: string };

function list<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

export async function loadBrandBrain(businessId: string): Promise<BrandBrain> {
  const business = await prisma.business.findUnique({ where: { id: businessId }, include: { profile: true } });
  if (!business) throw new AppError("NOT_FOUND", "Business not found");
  const [insights, recent] = await Promise.all([
    prisma.performanceInsight.findMany({ where: { businessId, isActive: true, isDismissed: false }, orderBy: { confidence: "desc" }, take: 8 }),
    prisma.contentItem.findMany({ where: { businessId, topic: { not: null } }, orderBy: { createdAt: "desc" }, take: 20, select: { topic: true } }),
  ]);
  const p = business.profile;
  return {
    business,
    profile: p,
    locale: p?.contentLanguage ?? business.languages[0] ?? "he",
    products: list<Named>(p?.products).map((x) => ({ name: x.name ?? "", description: x.description, price: x.price?.toString() })).filter((x) => x.name),
    services: list<Named>(p?.services).map((x) => ({ name: x.name ?? "", description: x.description, price: x.price?.toString() })).filter((x) => x.name),
    offers: list<Named>(p?.currentOffers).map((x) => ({ title: x.title ?? x.name ?? "", details: x.details ?? x.description, until: x.until })).filter((x) => x.title),
    insights: insights.map((i) => ({ scope: i.scope, title: i.title, detail: i.detail })),
    recentTopics: recent.map((r) => r.topic!).filter(Boolean),
    logoMediaId: business.logoMediaId,
  };
}

/** Onboarding stores category *keys*; the model should read words ("other" means: infer it from the description). */
const CATEGORY_LABEL: Record<string, string> = {
  cafe: "Café / restaurant", beauty: "Beauty & care", clinic: "Clinic / health", fitness: "Fitness & sports", retail: "Shop / retail",
  ecommerce: "Online store", realestate: "Real estate", consulting: "Consulting / coaching", services: "Service provider", education: "Education", events: "Events",
};
function categoryLabel(v: string | null | undefined) {
  if (!v || v === "other") return "";
  return CATEGORY_LABEL[v] ?? v;
}

export const BRAND_MIN_DESCRIPTION = 20;

/**
 * The minimum the AI needs to write about *this* business instead of generic filler: what it does
 * (a real description) and at least one product or service. Nothing is generated before that.
 */
export function brandReadiness(b: Pick<BrandBrain, "business" | "products" | "services">): { ready: boolean; missing: ("description" | "products")[] } {
  const missing: ("description" | "products")[] = [];
  if ((b.business.description ?? "").trim().length < BRAND_MIN_DESCRIPTION) missing.push("description");
  if (!b.products.length && !b.services.length) missing.push("products");
  return { ready: !missing.length, missing };
}

export function assertBrandReady(b: BrandBrain): void {
  const r = brandReadiness(b);
  if (!r.ready) throw new AppError("BRAND_INCOMPLETE", `Brand Brain incomplete: ${r.missing.join(", ")}`, { retryable: false });
}

export const LANGUAGE_NAME: Record<Locale, string> = { he: "Hebrew", en: "English", ar: "Arabic" };

const line = (label: string, value: unknown) => {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.length ? `- ${label}: ${value.join(", ")}\n` : "";
  const s = String(value).trim();
  return s ? `- ${label}: ${s}\n` : "";
};

/** Stable (cache-friendly) brand context. Volatile data (dates, request) goes in the user message, not here. */
export function brandContext(b: BrandBrain): string {
  const p = b.profile;
  const biz = b.business;
  const audience = p
    ? [
        p.audienceDescription,
        p.audienceAgeMin || p.audienceAgeMax ? `ages ${p.audienceAgeMin ?? "?"}-${p.audienceAgeMax ?? "?"}` : "",
        p.audienceGender && p.audienceGender !== "all" ? `mostly ${p.audienceGender}` : "",
        p.audienceType,
        p.audienceRegions.length ? `regions: ${p.audienceRegions.join(", ")}` : "",
        p.audienceInterests.length ? `interests: ${p.audienceInterests.join(", ")}` : "",
        p.customerTypes.length ? `customer types: ${p.customerTypes.join(", ")}` : "",
      ].filter(Boolean).join("; ")
    : "";
  return [
    `# BRAND BRAIN — ${biz.name}`,
    line("Industry / category", [...new Set([biz.industry, biz.category].map(categoryLabel).filter(Boolean))].join(" / ")),
    line("Description", biz.description),
    line("Location", [biz.city, biz.country].filter(Boolean).join(", ")),
    line("Service area", biz.serviceArea),
    line("Website", biz.website),
    line("Target audience", audience),
    line("Marketing goals", p?.marketingGoals),
    line("Brand style", [...(p?.brandStyles ?? []), p?.customStyle].filter(Boolean)),
    line("Tone of voice", p?.toneOfVoice),
    line("Brand colors", p?.brandColors),
    line("Preferred visual style", p?.visualStyle),
    line("Products", b.products.map((x) => `${x.name}${x.price ? ` (${x.price})` : ""}${x.description ? ` — ${x.description}` : ""}`)),
    line("Services", b.services.map((x) => `${x.name}${x.price ? ` (${x.price})` : ""}${x.description ? ` — ${x.description}` : ""}`)),
    line("Current offers", b.offers.map((o) => `${o.title}${o.details ? ` — ${o.details}` : ""}${o.until ? ` (until ${o.until})` : ""}`)),
    line("Unique selling points", p?.uniqueSellingPoints),
    line("Important messages", p?.importantMessages),
    line("NEVER say / avoid", p?.doNotSay),
    line("Preferred CTAs", p?.preferredCtas),
    line("Preferred hashtags", p?.preferredHashtags),
    line("Research summary", p?.aiSummary),
    line("Their own Instagram — what works", (p?.instagramAudit as { whatWorks?: string[] } | null)?.whatWorks),
    line("Their own Instagram — what doesn't", (p?.instagramAudit as { whatDoesnt?: string[] } | null)?.whatDoesnt),
    line("How to beat competitors", (p?.competitorReport as { howToWin?: string[] } | null)?.howToWin),
    line("Gaps competitors leave open", (p?.competitorReport as { gaps?: string[] } | null)?.gaps),
    b.insights.length ? `- Learned from past performance:\n${b.insights.map((i) => `  • [${i.scope}] ${i.title}${i.detail ? ` — ${i.detail}` : ""}`).join("\n")}\n` : "",
    line("Content language", LANGUAGE_NAME[b.locale]),
    playbookContext(biz, p?.creativePlaybook),
  ].join("");
}

/**
 * Words the owner's customers in the Galilee really say, where the model tends to pick another region's word.
 * Checked with a local owner; used for captions and for every spoken line.
 */
const LOCAL_WORDS = "the charcoal grill is كانون (الكانون، عالكانون), never منقل; the butcher is لحّام (اللحّام), never ملحّم / ملحم / جزّار / قصّاب; the butcher shop is ملحمة. This holds even when the Brand Brain, the planner's notes or an earlier version use the other word";

/**
 * How the content should sound, beyond "which language". Arabic for an Israeli business means the
 * colloquial Arabic of Arab citizens of Israel ("عرب الـ48": Galilee, Triangle, Negev, mixed cities),
 * not Modern Standard Arabic and not Gulf/Egyptian dialects, which read as foreign or as an ad agency.
 */
export function languageStyleGuide(b: BrandBrain): string {
  if (b.locale !== "ar" || (b.business.country && b.business.country !== "IL")) return "";
  return `
Arabic style (important): write the way Arabs in Israel ("عرب الـ48") actually talk and post — local Palestinian colloquial Arabic, as heard in the Galilee, the Triangle, Nazareth, Haifa and the Negev. Warm, everyday, like a local business owner talking to people from his own town.
- Hooks, captions, overlays, Reel scripts and voiceovers: colloquial (عامية). Use local forms: شو، هسّا/هلّق، كتير، منيح، بدّك/بدكم، إشي، وين، ليش، هيك، يلا، تعالوا، مش، عنّا، إلكم، بنستناكم، أهلا وسهلا فيكم.
- Spell words the way locals write them on Instagram (e.g. "عنّا" not "لدينا", "بدكم" not "تريدون", "منيح" not "جيد", "هيك" not "هكذا").
- Never use Modern Standard / formal Arabic phrasing (لدينا، نقدّم لكم، يسرّنا، حيث أنّ، تريدون، قم بـ) except in a short formal line when the brand tone is formal.
- Never use Egyptian, Gulf or Lebanese-only words (دلوقتي، إزيك، زي كده، إيش، وايد، شلونك، هيدا).
- Local vocabulary: ${LOCAL_WORDS}.
- Hebrew loanwords only where locals genuinely use them in writing and only if the brand already does; otherwise keep it Arabic.
- Local context: prices in ₪ (شيكل), local towns and places by their Arabic names, local occasions and habits (العرس، العيد، رمضان، الحارة، البلد).
- Voiceover lines must sound natural when read aloud by a local speaker: short sentences, spoken rhythm, no tashkeel except where needed to avoid a misreading.
`;
}

/** True for a business in Israel (Arabic there is the dialect of Arab citizens of Israel, not Egyptian/Gulf/MSA). */
function inIsrael(b: BrandBrain): boolean {
  const biz = b.business;
  return biz.timezone === "Asia/Jerusalem" || /^\+?972/.test((biz.phone ?? biz.whatsapp ?? "").replace(/[\s-]/g, "")) || /\.co\.il|\.org\.il|\.il\b/i.test(biz.website ?? "");
}

/** How customers of this business actually speak: the register for captions and, above all, voiceovers. */
export function spokenDialect(b: BrandBrain): string {
  if (b.locale === "ar") {
    return inIsrael(b)
      ? "the everyday spoken Arabic of Arab citizens of Israel (\"عرب الـ48\", Galilee / Triangle): colloquial northern Palestinian, e.g. شو، هيك، كتير، بدّك، منيح، إشي، هلّأ، مش، ليش، عشان، بلاش/ببلاش, with the Hebrew loanwords people there really use when natural. Never Egyptian, Gulf or formal MSA. Local vocabulary: " + LOCAL_WORDS
      : "the everyday colloquial Arabic of the business's own city and customers (never formal MSA in speech)";
  }
  if (b.locale === "he") return "natural everyday Israeli Hebrew, as people really talk";
  return "natural conversational English";
}

export function agentSystemPrompt(role: string, b: BrandBrain, extra = ""): string {
  return `You are the ${role} on an AI marketing team that runs Instagram marketing for a small business.
Work like a senior specialist at a top agency: specific, practical, on-brand, never generic.

Rules:
- Write all customer-facing text in ${LANGUAGE_NAME[b.locale]} (natural, native phrasing — not translated-sounding). Hashtags may mix languages.
- The Brand Brain below may be written in a different language. Translate and adapt its products, offers and messages into ${LANGUAGE_NAME[b.locale]}; keep the business name and brand names as written (transliterate only where that is the common local usage).
- Never mix alphabets inside one word or hashtag (e.g. Arabic + Hebrew letters). A hashtag is entirely in one script; translate the Brand Brain's hashtags or keep them as-is in their own language.
- Respect the brand's tone, style and the "NEVER say" list strictly.
- Write every number with Western digits 0-9 (e.g. 14, ₪80, 09:00, 24/7), never Arabic-Indic digits like ١٤.
- Never invent prices, discounts, guarantees or claims that are not in the Brand Brain.
- Never invent numbers or statistics (staff counts, bookings, percentages, results). Use a number only if it is in the Brand Brain or clearly visible in the picture the post shows; otherwise say it without a number.
- Never promise specific results (views, sales). Scores are recommendations only.
- Learn from competitors and trends but never copy their content.
- Prefer concrete details from the Brand Brain (products, location, USPs) over filler.
${languageStyleGuide(b)}${extra}
${brandContext(b)}`;
}

export function pick<T>(locale: Locale, v: { he: T; en: T; ar: T }): T {
  return v[locale];
}

/** Deterministic pseudo-random for fixtures (stable per business + seed). */
export function seeded(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
