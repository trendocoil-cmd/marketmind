import { prisma } from "@marketmind/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { latestAutofillRun } from "@marketmind/services/agents/autofill";
import { AutofillPanel } from "@/app/onboarding/autofill-panel";
import { AssetsStep, AudienceStep, BrandStep, GoalsStep } from "@/app/onboarding/steps";
import { getLocale, getMessages } from "@/i18n/server";
import { assetItems, audienceDefaults, brandDefaults, goalsDefaults } from "@/lib/brand-forms";
import { requireBusiness } from "@/lib/session";

export const metadata: Metadata = { title: "Brand Brain" };

export default async function BrandSettingsPage() {
  const ctx = await requireBusiness();
  if (!ctx.permissions.includes("brand.edit")) redirect("/app/settings/notifications");
  const locale = await getLocale();
  const [t, s] = await Promise.all([getMessages("onboarding", locale), getMessages("settings", locale)]);
  const [profile, assets, autofill] = await Promise.all([prisma.businessProfile.findUnique({ where: { businessId: ctx.business.id } }), assetItems(ctx.business.id), latestAutofillRun(ctx.business.id)]);
  const k = profile?.updatedAt.getTime();
  const e = { save: s.save, saved: s.saved };
  return (
    <>
      <p className="text-sm text-muted">{s.brandIntro}</p>
      <AutofillPanel t={t.autofill} run={autofill && { id: autofill.id, status: autofill.status }} />
      <BrandStep key={`b${k}`} t={t} d={brandDefaults(profile)} embedded={e} />
      <AudienceStep key={`a${k}`} t={t} d={audienceDefaults(profile)} embedded={e} />
      <GoalsStep key={`g${k}`} t={t} d={goalsDefaults(profile)} embedded={e} />
      <AssetsStep key={`s${autofill?.finishedAt?.getTime()}`} t={t} assets={assets} embedded={e} />
    </>
  );
}
