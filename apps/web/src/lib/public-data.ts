import "server-only";
import { DEFAULT_PLANS, createLogger } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { publicPlans } from "@marketmind/services/billing";
import { getTrialSettings } from "@marketmind/services/entitlements";
import type { PricingPlan } from "@/components/landing/pricing";
import type { Locale } from "@/i18n/config";
import { loc } from "./format";

const log = createLogger("public-data");

/** Plans for pricing tables — DB (admin-editable) with code defaults as a safety net. */
export async function pricingPlans(locale: Locale): Promise<PricingPlan[]> {
  try {
    const plans = await publicPlans();
    if (plans.length) {
      return plans.map((p) => ({
        key: p.key,
        name: loc(p.nameI18n, locale) || p.name,
        monthlyPrice: p.monthlyPrice,
        yearlyPrice: p.yearlyPrice,
        currency: p.currency,
        isPopular: p.isPopular,
        features: Array.isArray(p.features) ? (p.features as unknown[]).map((f) => loc(f, locale)) : [],
      }));
    }
  } catch (e) {
    log.warn("plans.fallback", { error: String(e) });
  }
  return DEFAULT_PLANS.map((p) => ({ key: p.key, name: p.name[locale], monthlyPrice: p.monthlyPrice, yearlyPrice: p.yearlyPrice, currency: "ILS", isPopular: !!p.isPopular, features: p.features.map((f) => f[locale]) }));
}

export async function trialDays(): Promise<number> {
  try {
    const t = await getTrialSettings();
    return t.mode === "days" && !t.requireCard ? t.days : 0;
  } catch {
    return 0;
  }
}

export async function publishedTestimonials(locale: Locale) {
  try {
    const rows = await prisma.testimonial.findMany({ where: { isPublished: true }, orderBy: { sortOrder: "asc" }, take: 9 });
    return rows.map((r) => ({ id: r.id, businessName: r.businessName, ownerName: r.ownerName, photoUrl: r.photoUrl, review: loc(r.review, locale), result: loc(r.result, locale), rating: r.rating }));
  } catch {
    return [];
  }
}

export async function faqItems(locale: Locale, category?: string) {
  try {
    const rows = await prisma.faqItem.findMany({ where: { isPublished: true, ...(category ? { category } : {}) }, orderBy: { sortOrder: "asc" } });
    return rows.map((r) => ({ id: r.id, q: loc(r.question, locale), a: loc(r.answer, locale), category: r.category }));
  } catch {
    return [];
  }
}
