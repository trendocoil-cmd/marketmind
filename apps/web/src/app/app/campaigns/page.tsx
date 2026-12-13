import { prisma } from "@marketmind/db";
import { campaignSuggestions } from "@marketmind/services/business";
import { CalendarHeart, Megaphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ContentRow } from "@/components/content/content-card";
import { Badge } from "@/components/ui/primitives";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { fmt } from "@/i18n/messages/define";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { listContent } from "@/lib/content-data";
import { addDays, daysBetween, ymdOf } from "@/lib/dates";
import { dateOnly } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { CampaignForm } from "./campaign-form";

export const metadata: Metadata = { title: "Campaigns" };

export default async function CampaignsPage({ searchParams }: PageProps<"/app/campaigns">) {
  const ctx = await requireBusiness();
  const sp = await searchParams;
  const locale = await getLocale();
  const [t, dict] = await Promise.all([getMessages("content", locale), getDictionary(locale)]);
  const tz = ctx.business.timezone;
  const [campaigns, suggestions] = await Promise.all([
    prisma.campaign.findMany({ where: { businessId: ctx.business.id }, orderBy: { startDate: "desc" }, include: { _count: { select: { items: true } } } }),
    campaignSuggestions(ctx.business.id).catch(() => []),
  ]);
  const itemsByCampaign = await Promise.all(campaigns.slice(0, 6).map((c) => listContent({ businessId: ctx.business.id, campaignId: c.id, status: { not: "ARCHIVED" } }, { take: 4 })));
  const today = ymdOf(new Date(), tz);
  const canManage = ctx.permissions.includes("campaign.manage");
  const fromSuggestion = typeof sp.occasion === "string" ? suggestions.find((s) => s.key === sp.occasion) : undefined;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t.campaigns.title} subtitle={t.campaigns.subtitle} />

      {suggestions.length > 0 && canManage && (
        <section>
          <h2 className="mb-1 text-lg font-semibold">{t.campaigns.suggestions}</h2>
          <p className="mb-4 text-sm text-muted">{t.campaigns.suggestionsDesc}</p>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:px-0 lg:grid-cols-4">
            {suggestions.slice(0, 8).map((s) => (
              <Link key={`${s.key}-${s.date}`} href={`/app/campaigns?occasion=${s.key}#new`} className="flex w-60 shrink-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-4 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift sm:w-auto">
                <CalendarHeart className="size-5 text-pink-500" />
                <span className="font-semibold">{s.name[locale]}</span>
                <span className="text-xs text-muted">{dateOnly(new Date(`${s.date}T12:00:00Z`), locale)} · {fmt(t.campaigns.daysAway, { days: Math.max(0, daysBetween(today, s.date)) })}</span>
                <span className="mt-1 text-sm font-medium text-brand">{t.campaigns.useSuggestion} →</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {canManage && (
        <section id="new" className="scroll-mt-24">
          <CampaignForm
            key={fromSuggestion?.key ?? "blank"}
            t={t.campaigns}
            defaults={fromSuggestion ? { name: fromSuggestion.name[locale], occasionKey: fromSuggestion.key, startDate: addDays(fromSuggestion.date, -fromSuggestion.leadDays) < today ? today : addDays(fromSuggestion.date, -fromSuggestion.leadDays), endDate: fromSuggestion.date } : { startDate: today, endDate: addDays(today, 7) }}
            open={Boolean(fromSuggestion) || campaigns.length === 0}
          />
        </section>
      )}

      <section className="flex flex-col gap-4">
        {campaigns.length === 0 ? (
          <EmptyState icon={Megaphone} title={t.campaigns.empty} description={t.campaigns.emptyDesc} />
        ) : (
          campaigns.map((c, idx) => (
            <div key={c.id} className="rounded-2xl border border-border bg-surface p-5 shadow-soft">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-semibold">{c.name}</h3>
                  <p className="text-sm text-muted">{dateOnly(c.startDate, locale, tz)} – {dateOnly(c.endDate, locale, tz)} · {fmt(t.campaigns.items, { count: c._count.items })}</p>
                  {(c.offer || c.goal) && <p className="mt-1 text-sm">{[c.offer, c.goal].filter(Boolean).join(" · ")}</p>}
                </div>
                <Badge tone={c.status === "ACTIVE" ? "emerald" : c.status === "COMPLETED" ? "slate" : c.status === "CANCELED" ? "rose" : "amber"}>{t.campaigns.status[c.status]}</Badge>
              </div>
              {itemsByCampaign[idx] && itemsByCampaign[idx].length > 0 && (
                <div className="mt-3 grid gap-1 sm:grid-cols-2">{itemsByCampaign[idx].map((i) => <ContentRow key={i.id} item={i} dict={dict} locale={locale} tz={tz} />)}</div>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
