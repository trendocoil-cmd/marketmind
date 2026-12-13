import { prisma } from "@marketmind/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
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
  const [profile, assets] = await Promise.all([prisma.businessProfile.findUnique({ where: { businessId: ctx.business.id } }), assetItems(ctx.business.id)]);
  const e = { save: s.save, saved: s.saved };
  return (
    <>
      <p className="text-sm text-muted">{s.brandIntro}</p>
      <BrandStep t={t} d={brandDefaults(profile)} embedded={e} />
      <AudienceStep t={t} d={audienceDefaults(profile)} embedded={e} />
      <GoalsStep t={t} d={goalsDefaults(profile)} embedded={e} />
      <AssetsStep t={t} assets={assets} embedded={e} />
    </>
  );
}
