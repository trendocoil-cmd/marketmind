import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@marketmind/db";
import { getActiveSubscription } from "@marketmind/services/entitlements";
import { isMockSocial } from "@marketmind/services/social/connections";
import { instagramAssisted, pendingInstagramRequest } from "@marketmind/services/social/assisted";
import { fmt } from "@/i18n/messages/define";
import { getLocale, getMessages } from "@/i18n/server";
import { cn } from "@/lib/cn";
import { loc } from "@/lib/format";
import { pricingPlans, trialDays } from "@/lib/public-data";
import { getMembership } from "@/lib/session";
import { assetItems, audienceDefaults, brandDefaults, businessDefaults, goalsDefaults } from "@/lib/brand-forms";
import { latestAutofillRun } from "@marketmind/services/agents/autofill";
import { AutofillPanel } from "./autofill-panel";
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
  // Forms remount with fresh defaults once the AI auto-fill writes the profile.
  const k = profile?.updatedAt.getTime();
  const autofill = business && step >= 2 && step <= 4 ? await latestAutofillRun(business.id) : null;

  let content: React.ReactNode;
  switch (step) {
    case 1:
      content = <BusinessStep t={t} d={businessDefaults(business, profile)} />;
      break;
    case 2:
      content = <AudienceStep key={k} t={t} d={audienceDefaults(profile)} />;
      break;
    case 3:
      content = <GoalsStep key={k} t={t} d={goalsDefaults(profile)} />;
      break;
    case 4:
      content = <BrandStep key={k} t={t} d={brandDefaults(profile)} />;
      break;
    case 5: {
      content = <AssetsStep t={t} assets={await assetItems(business!.id)} />;
      break;
    }
    case 6: {
      const conn = await prisma.socialConnection.findFirst({ where: { businessId: business!.id, platform: "INSTAGRAM", status: "CONNECTED" } });
      const assisted = !conn && (await instagramAssisted()) ? { pending: Boolean(await pendingInstagramRequest(business!.id)), phone: business!.phone ?? undefined } : null;
      content = <SocialStep t={t} connected={conn ? (conn.username ?? conn.displayName ?? "instagram") : null} mock={isMockSocial()} status={typeof sp.social === "string" ? sp.social : undefined} assisted={assisted} />;
      break;
    }
    default: {
      const [plans, days, sub, landing] = await Promise.all([pricingPlans(locale), trialDays(), getActiveSubscription(business!.id), getMessages("landing", locale)]);
      const used = await prisma.subscription.count({ where: { businessId: business!.id, status: { not: "INCOMPLETE" } } });
      content = (
        <PlanStep t={t} plans={plans} trialDays={used ? 0 : days} locale={locale} perMonth={landing.pricing.perMonth}
          activePlan={sub ? loc(sub.plan.nameI18n, locale) || sub.plan.name : null}
          initialPlan={typeof sp.plan === "string" ? sp.plan : ((await cookies()).get("mm_plan")?.value ?? undefined)} />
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
            <span key={i} className={cn("h-1.5 flex-1 rounded-full transition-colors", i < step ? "bg-brand" : i < reached ? "bg-brand-200" : "bg-border")} />
          ))}
        </div>
      </div>
      {business && step >= 2 && step <= 4 && <AutofillPanel t={t.autofill} run={autofill && { id: autofill.id, status: autofill.status }} />}
      <div className="rounded-3xl border border-border bg-surface p-5 shadow-soft sm:p-8">{content}</div>
    </div>
  );
}
