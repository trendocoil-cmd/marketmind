import { prisma } from "@marketmind/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BusinessStep } from "@/app/onboarding/steps";
import { getLocale, getMessages } from "@/i18n/server";
import { businessDefaults } from "@/lib/brand-forms";
import { requireBusiness } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

export default async function BusinessSettingsPage() {
  const ctx = await requireBusiness();
  if (!ctx.permissions.includes("brand.edit")) redirect("/app/settings/notifications");
  const locale = await getLocale();
  const [t, s] = await Promise.all([getMessages("onboarding", locale), getMessages("settings", locale)]);
  const profile = await prisma.businessProfile.findUnique({ where: { businessId: ctx.business.id } });
  return <BusinessStep t={t} d={businessDefaults(ctx.business, profile)} embedded={{ save: s.save, saved: s.saved }} />;
}
