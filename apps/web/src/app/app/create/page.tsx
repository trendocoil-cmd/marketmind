import { prisma } from "@marketmind/db";
import { getEntitlements, usageThisPeriod } from "@marketmind/services/entitlements";
import { withUrls } from "@marketmind/services/media";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { requireBusiness } from "@/lib/session";
import { CreateForm } from "./create-form";

export const metadata: Metadata = { title: "Create" };

export default async function CreatePage({ searchParams }: PageProps<"/app/create">) {
  const ctx = await requireBusiness();
  if (!ctx.permissions.includes("content.create")) redirect("/app");
  const sp = await searchParams;
  const locale = await getLocale();
  const [t, onboarding, dict] = await Promise.all([getMessages("content", locale), getMessages("onboarding", locale), getDictionary(locale)]);
  const [media, campaigns, ent] = await Promise.all([
    prisma.mediaFile.findMany({ where: { businessId: ctx.business.id, deletedAt: null, kind: { in: ["IMAGE", "VIDEO"] } }, orderBy: { createdAt: "desc" }, take: 60 }),
    prisma.campaign.findMany({ where: { businessId: ctx.business.id, status: { in: ["ACTIVE", "DRAFT"] } }, select: { id: true, name: true }, orderBy: { startDate: "desc" } }),
    getEntitlements(ctx.business.id),
  ]);
  const usage = await usageThisPeriod(ctx.business.id, ent);
  const lib = await withUrls(media);
  const type = typeof sp.type === "string" && ["POST", "CAROUSEL", "REEL", "STORY"].includes(sp.type.toUpperCase()) ? (sp.type.toUpperCase() as "POST") : "POST";
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t.create.title} subtitle={t.create.subtitle} />
      <CreateForm
        t={t.create}
        goals={dict.goal}
        uploadLabels={onboarding.assets}
        locale={locale}
        initialType={type}
        initialDate={typeof sp.date === "string" ? sp.date : undefined}
        initialTopic={typeof sp.topic === "string" ? sp.topic.slice(0, 300) : undefined}
        initialGoal={typeof sp.goal === "string" ? sp.goal : undefined}
        initialCampaign={typeof sp.campaign === "string" ? sp.campaign : undefined}
        library={lib.map((m) => ({ id: m.id, kind: m.kind, fileName: m.fileName, url: m.url, thumbUrl: m.thumbUrl }))}
        campaigns={campaigns}
        storiesEnabled={(ent.limits["feature.stories"] ?? 0) > 0}
        usage={{ POST: { used: usage.posts, limit: ent.limits.posts_per_month ?? 0 }, REEL: { used: usage.reels, limit: ent.limits.reels_per_month ?? 0 }, STORY: { used: usage.stories, limit: ent.limits.stories_per_month ?? 0 } }}
      />
    </div>
  );
}
