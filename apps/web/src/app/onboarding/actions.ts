"use server";

import { AppError } from "@marketmind/core";
import { prisma, type Locale, type Prisma } from "@marketmind/db";
import { latestAutofillRun, startBrandAutofill } from "@marketmind/services/agents/autofill";
import { startCheckout, startTrial } from "@marketmind/services/billing";
import { completeOnboarding, createBusiness, removeBrandAsset, setOnboardingStep, updateBusinessInfo, updateProfile } from "@marketmind/services/business";
import { getActiveSubscription } from "@marketmind/services/entitlements";
import { can } from "@marketmind/services/permissions";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { action, formAction } from "@/lib/action";
import { getMembership } from "@/lib/session";
import { lines, list, parseProducts } from "@/lib/text";

/** Onboarding is done by the owner/admin of the business being set up (or a brand-new user). */
async function onboardingCtx() {
  const m = await getMembership();
  if (!m) throw new AppError("UNAUTHENTICATED");
  // Owners/admins run onboarding; the same forms are reused in Settings by anyone allowed to edit the brand.
  if (m.business && (!m.role || !can(m.role, "brand.edit"))) throw new AppError("FORBIDDEN");
  return m;
}

async function advance(businessId: string, from: number) {
  const b = await prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { onboardingStep: true } });
  if (b.onboardingStep < from + 1) await setOnboardingStep(businessId, from + 1);
  redirect(`/onboarding?step=${from + 1}`);
}

const opt = (max = 500) => z.string().trim().max(max).optional();
/** Set by the Settings page: save in place instead of advancing the onboarding wizard. */
const embedded = z.literal("1").optional();

function savedInSettings(d: { _embedded?: "1" }) {
  if (!d._embedded) return false;
  revalidatePath("/app", "layout");
  return true;
}
const LOCALES = ["he", "en", "ar"] as const;

export const saveBusinessStep = formAction(
  z.object({ _embedded: embedded,
    name: z.string().trim().min(2).max(120),
    category: opt(60),
    // What the AI needs to write about *this* business (see brandReadiness): a real description + one product/service.
    description: z.string().trim().max(2000).optional(),
    city: opt(100),
    address: opt(200),
    serviceArea: opt(200),
    phone: opt(30),
    whatsapp: opt(30),
    website: z.string().trim().max(300).url().optional().or(z.literal("").transform(() => undefined)),
    // One language for everything the AI writes and says (posts, captions, Reel voiceover and subtitles).
    contentLanguage: z.enum(LOCALES).optional(),
    products: z.string().trim().max(4000).optional(),
    usp: opt(2000),
  }).superRefine((d, ctx) => {
    // With a website the AI reads what the business does and sells from it; without one the owner must say.
    if (d.website) return;
    if ((d.description ?? "").length < 20) ctx.addIssue({ code: "custom", path: ["description"], message: "@errors.DESCRIPTION_SHORT" });
    if (!(d.products ?? "").split("\n").some((l) => l.trim())) ctx.addIssue({ code: "custom", path: ["products"], message: "@errors.PRODUCTS_REQUIRED" });
  }),
  async (d) => {
    const m = await onboardingCtx();
    const info = { name: d.name, industry: d.category, category: d.category, description: d.description, city: d.city, address: d.address, serviceArea: d.serviceArea, phone: d.phone, whatsapp: d.whatsapp, website: d.website, languages: [d.contentLanguage ?? "he"] as Locale[] };
    let businessId = m.business?.id;
    if (!businessId) {
      const b = await createBusiness(m.user.id, info);
      businessId = b.id;
      await prisma.session.update({ where: { id: m.session.id }, data: { activeBusinessId: b.id } });
    } else {
      await updateBusinessInfo(businessId, info);
    }
    await updateProfile(businessId, {
      products: parseProducts(d.products ?? "") as Prisma.InputJsonValue,
      uniqueSellingPoints: lines(d.usp),
      contentLanguage: info.languages[0],
    });
    if (savedInSettings(d)) return;
    // First pass through onboarding: let the Brand Manager pre-fill audience, goals and brand while the owner goes on.
    if (!(await latestAutofillRun(businessId))) await startBrandAutofill(businessId).catch(() => undefined);
    await advance(businessId, 1);
  },
);

export const saveAudienceStep = formAction(
  z.object({ _embedded: embedded,
    audienceDescription: opt(2000),
    ageMin: z.coerce.number().int().min(0).max(100).optional(),
    ageMax: z.coerce.number().int().min(0).max(120).optional(),
    gender: z.enum(["all", "female", "male"]).optional(),
    audienceType: z.enum(["B2C", "B2B", "BOTH"]).optional(),
    regions: opt(500),
    interests: opt(1000),
    pains: opt(2000),
  }),
  async (d) => {
    const m = await onboardingCtx();
    if (!m.business) redirect("/onboarding?step=1");
    await updateProfile(m.business.id, {
      audienceDescription: [d.audienceDescription, ...(lines(d.pains).length ? [`Needs / pains: ${lines(d.pains).join("; ")}`] : [])].filter(Boolean).join("\n") || null,
      audienceAgeMin: d.ageMin ?? null,
      audienceAgeMax: d.ageMax ?? null,
      audienceGender: d.gender ?? "all",
      audienceType: d.audienceType ?? "B2C",
      audienceRegions: list(d.regions),
      audienceInterests: list(d.interests),
      customerTypes: lines(d.pains),
    });
    if (savedInSettings(d)) return;
    await advance(m.business.id, 2);
  },
);

export const saveGoalsStep = formAction(
  z.object({ _embedded: embedded, goals: z.array(z.string().max(40)).max(8).optional(), offers: opt(2000) }),
  async (d) => {
    const m = await onboardingCtx();
    if (!m.business) redirect("/onboarding?step=1");
    await updateProfile(m.business.id, {
      marketingGoals: (d.goals ?? []).slice(0, 3),
      currentOffers: lines(d.offers).map((title) => ({ title })) as Prisma.InputJsonValue,
    });
    if (savedInSettings(d)) return;
    await advance(m.business.id, 3);
  },
);

export const saveBrandStep = formAction(
  z.object({ _embedded: embedded,
    styles: z.array(z.string().max(30)).max(8).optional(),
    customStyle: opt(200),
    tone: opt(40),
    colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(6).optional(),
    doNotSay: opt(1000),
    ctas: opt(1000),
    hashtags: opt(1000),
    holidays: z.array(z.enum(["jewish", "muslim", "christian", "druze"])).max(4).optional(),
  }),
  async (d) => {
    const m = await onboardingCtx();
    if (!m.business) redirect("/onboarding?step=1");
    await updateProfile(m.business.id, {
      brandStyles: d.styles ?? [],
      customStyle: d.customStyle ?? null,
      toneOfVoice: d.tone ?? null,
      brandColors: d.colors ?? [],
      doNotSay: lines(d.doNotSay),
      preferredCtas: lines(d.ctas),
      holidayCommunities: d.holidays ?? [],
      preferredHashtags: (d.hashtags ?? "").split(/[\s,]+/).map((h) => h.replace(/^#/, "").trim()).filter(Boolean).slice(0, 30),
    });
    if (savedInSettings(d)) return;
    await advance(m.business.id, 4);
  },
);

/** "Auto-fill with AI" button (onboarding + Settings → Brand Brain). Returns the run id to poll. */
export const startAutofill = action(z.object({ replace: z.boolean().optional() }), async ({ replace }) => {
  const m = await onboardingCtx();
  if (!m.business) throw new AppError("NOT_FOUND");
  return { runId: await startBrandAutofill(m.business.id, { replace }) };
});

export async function nextStep(from: number) {
  const m = await onboardingCtx();
  if (!m.business) redirect("/onboarding?step=1");
  await advance(m.business.id, from);
}

export const removeAsset = action(z.object({ assetId: z.string().max(40) }), async ({ assetId }) => {
  const m = await onboardingCtx();
  if (!m.business) throw new AppError("NOT_FOUND");
  await removeBrandAsset(m.business.id, assetId);
});

export const choosePlan = action(z.object({ plan: z.string().max(20), interval: z.enum(["MONTH", "YEAR"]).default("MONTH"), trial: z.boolean().default(false) }), async ({ plan, interval, trial }) => {
  const m = await onboardingCtx();
  if (!m.business) throw new AppError("NOT_FOUND");
  if (m.role !== "OWNER") throw new AppError("FORBIDDEN");
  if (!(await getActiveSubscription(m.business.id))) {
    if (trial) {
      const sub = await startTrial(m.business.id, plan, m.user.id);
      if (!sub) return { checkoutUrl: await startCheckout(m.business.id, m.user.id, plan, interval, { returnPath: "/onboarding?step=7" }) };
    } else {
      return { checkoutUrl: await startCheckout(m.business.id, m.user.id, plan, interval, { returnPath: "/onboarding?step=7" }) };
    }
  }
  const runId = await completeOnboarding(m.business.id, m.user.id);
  redirect(`/onboarding/launch?run=${runId}`);
});

export async function launchTeam() {
  const m = await onboardingCtx();
  if (!m.business) redirect("/onboarding?step=1");
  if (!(await getActiveSubscription(m.business.id))) redirect("/onboarding?step=7");
  const runId = await completeOnboarding(m.business.id, m.user.id);
  redirect(`/onboarding/launch?run=${runId}`);
}
