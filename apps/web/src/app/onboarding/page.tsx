import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { prisma } from "@marketmind/db";
import { getActiveSubscription } from "@marketmind/services/entitlements";
import { withUrls } from "@marketmind/services/media";
import { isMockSocial } from "@marketmind/services/social/connections";
import { fmt } from "@/i18n/messages/define";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { loc } from "@/lib/format";
import { pricingPlans, trialDays } from "@/lib/public-data";
import { getMembership } from "@/lib/session";
import { productsToText } from "@/lib/text";
import { AssetsStep, AudienceStep, BrandStep, BusinessStep, GoalsStep, PlanStep, SocialStep } from "./steps";

export const metadata: Metadata = { title: "Onboarding" };

const TOTAL = 7;

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  const sp = await searchParams;
  const m = await getMembership();
  if (!m) redirect("/login?next=/onboarding");
  if (m.business?.onboardingCompleted) redirect("/app");
  if (m.business && m.role !== "OWNER" && m.role !== "ADMIN") redirect("/app");

  const locale = await getLocale();
  const t = await getMessages("onboarding", locale);
  const reached = Math.min(m.business?.onboardingStep ?? 1, TOTAL);
  const requested = Number(sp.step);
  const step = Number.isInteger(requested) && requested >= 1 && requested <= reached ? requested : reached;
  const business = m.business;
  const profile = business ? await prisma.businessProfile.findUnique({ where: { businessId: business.id } }) : null;

  let content: React.ReactNode;
  switch (step) {
    case 1:
      content = (
        <BusinessStep t={t} d={{
          name: business?.name, category: business?.category ?? undefined, description: business?.description ?? undefined, city: business?.city ?? undefined,
          address: business?.address ?? undefined, serviceArea: business?.serviceArea ?? undefined, phone: business?.phone ?? undefined, whatsapp: business?.whatsapp ?? undefined,
          website: business?.website ?? undefined, languages: business?.languages, products: productsToText(profile?.products), usp: profile?.uniqueSellingPoints.join("\n"),
        }} />
      );
      break;
    case 2:
      content = (
        <AudienceStep t={t} d={{
          audienceDescription: profile?.audienceDescription?.split("\nNeeds / pains:")[0] ?? undefined, ageMin: profile?.audienceAgeMin, ageMax: profile?.audienceAgeMax, gender: profile?.audienceGender,
          audienceType: profile?.audienceType, regions: profile?.audienceRegions.join(", "), interests: profile?.audienceInterests.join(", "), pains: profile?.customerTypes.join("\n"),
        }} />
      );
      break;
    case 3:
      content = <GoalsStep t={t} d={{ goals: profile?.marketingGoals ?? [], offers: Array.isArray(profile?.currentOffers) ? (profile.currentOffers as { title?: string }[]).map((o) => o.title).filter(Boolean).join("\n") : "" }} />;
      break;
    case 4:
      content = (
        <BrandStep t={t} d={{
          styles: profile?.brandStyles ?? [], customStyle: profile?.customStyle ?? undefined, tone: profile?.toneOfVoice ?? undefined, colors: profile?.brandColors ?? [],
          doNotSay: profile?.doNotSay.join("\n"), ctas: profile?.preferredCtas.join("\n"), hashtags: profile?.preferredHashtags.map((h) => `#${h}`).join(" "),
        }} />
      );
      break;
    case 5: {
      const assets = await prisma.brandAsset.findMany({ where: { businessId: business!.id }, include: { media: true }, orderBy: { createdAt: "asc" } });
      const media = await withUrls(assets.map((a) => a.media));
      content = <AssetsStep t={t} assets={assets.map((a, i) => ({ id: a.media.id, kind: a.media.kind, fileName: a.media.fileName, url: media[i]!.url, thumbUrl: media[i]!.thumbUrl, assetId: a.id, type: a.type }))} />;
      break;
    }
    case 6: {
      const conn = await prisma.socialConnection.findFirst({ where: { businessId: business!.id, platform: "INSTAGRAM", status: "CONNECTED" } });
      content = <SocialStep t={t} connected={conn ? (conn.username ?? conn.displayName ?? "instagram") : null} mock={isMockSocial()} status={typeof sp.social === "string" ? sp.social : undefined} />;
      break;
    }
    default: {
      const [plans, days, sub, landing] = await Promise.all([pricingPlans(locale), trialDays(), getActiveSubscription(business!.id), getMessages("landing", locale)]);
      const used = await prisma.subscription.count({ where: { businessId: business!.id, status: { not: "INCOMPLETE" } } });
      content = (
        <PlanStep t={t} plans={plans} trialDays={used ? 0 : days} locale={locale} perMonth={landing.pricing.perMonth}
          activePlan={sub ? loc(sub.plan.nameI18n, locale) || sub.plan.name : null}
          initialPlan={typeof sp.plan === "string" ? sp.plan : undefined} />
      );
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <div>
        <div className="mb-3 flex items-center justify-between text-sm">
          <span className="font-semibold">{t.steps[step - 1]}</span>
          <span className="text-muted">{fmt(t.progress, { step, total: TOTAL })}</span>
        </div>
        <div className="flex gap-1.5" aria-hidden>
          {Array.from({ length: TOTAL }, (_, i) => (
            <span key={i} className={cn("h-1.5 flex-1 rounded-full transition-colors", i < step ? "bg-[linear-gradient(90deg,var(--brand),var(--brand-accent))]" : i < reached ? "bg-brand-200" : "bg-border")} />
          ))}
        </div>
      </div>
      <div className="rounded-3xl border border-border bg-surface p-5 shadow-soft sm:p-8">{content}</div>
    </div>
  );
}
