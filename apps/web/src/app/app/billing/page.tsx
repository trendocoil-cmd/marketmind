import { prisma } from "@marketmind/db";
import { getActiveSubscription, getCreditBalances, getEntitlements, usageThisPeriod } from "@marketmind/services/entitlements";
import { storageUsedBytes } from "@marketmind/services/media";
import { AlertTriangle, CheckCircle2, CreditCard, FileText, Receipt, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/primitives";
import { PageHeader, Progress } from "@/components/ui/page";
import { fmt } from "@/i18n/messages/define";
import { getLocale, getMessages } from "@/i18n/server";
import { bytes, dateOnly, loc, money, num } from "@/lib/format";
import { pricingPlans } from "@/lib/public-data";
import { requireBusiness } from "@/lib/session";
import { BuyPack, PlanPicker, SubscriptionControls } from "./billing-client";

export const metadata: Metadata = { title: "Billing" };

const INVOICE_TONE = { PAID: "emerald", OPEN: "amber", DRAFT: "slate", VOID: "slate", UNCOLLECTIBLE: "red", REFUNDED: "sky", FAILED: "red" } as const;

export default async function BillingPage({ searchParams }: PageProps<"/app/billing">) {
  const ctx = await requireBusiness();
  if (!ctx.permissions.includes("billing.view")) redirect("/app");
  const sp = await searchParams;
  const locale = await getLocale();
  const t = (await getMessages("growth", locale)).billing;
  const b = ctx.business;
  const canManage = ctx.permissions.includes("billing.manage");

  const [sub, ent, credits, plans, packs, invoices, storage, members, socials] = await Promise.all([
    getActiveSubscription(b.id),
    getEntitlements(b.id),
    getCreditBalances(b.id),
    pricingPlans(locale),
    prisma.creditPack.findMany({ where: { isActive: true }, orderBy: [{ type: "asc" }, { price: "asc" }] }),
    prisma.invoice.findMany({ where: { businessId: b.id }, orderBy: { createdAt: "desc" }, take: 24 }),
    storageUsedBytes(b.id),
    prisma.teamMember.count({ where: { businessId: b.id } }),
    prisma.socialConnection.count({ where: { businessId: b.id, status: "CONNECTED" } }),
  ]);
  const usage = await usageThisPeriod(b.id, ent);
  const pending = sub?.pendingPlanId ? await prisma.plan.findUnique({ where: { id: sub.pendingPlanId }, select: { name: true, nameI18n: true } }) : null;
  const tz = b.timezone;
  const L = ent.limits as Record<string, number | undefined>;
  const meters: { label: string; used: number; max: number; fmt?: (n: number) => string }[] = [
    { label: t.limits.posts, used: usage.posts, max: L.posts_per_month ?? 0 },
    { label: t.limits.reels, used: usage.reels, max: L.reels_per_month ?? 0 },
    { label: t.limits.stories, used: usage.stories, max: L.stories_per_month ?? 0 },
    { label: t.limits.storage, used: storage, max: (L.storage_mb ?? 0) * 1024 * 1024, fmt: (n: number) => bytes(n, locale) },
    { label: t.limits.team, used: members, max: L.team_members ?? 0 },
    { label: t.limits.social, used: socials, max: L.social_accounts ?? 0 },
  ].filter((m) => m.max !== 0);

  const status = typeof sp.status === "string" ? sp.status : null;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t.title} subtitle={t.subtitle} />

      {status === "success" && <Banner tone="ok" text={t.success} />}
      {status === "canceled" && <Banner tone="warn" text={t.canceled} />}
      {sub?.status === "PAST_DUE" && <Banner tone="warn" text={t.pastDue} />}

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="relative overflow-hidden rounded-3xl border border-border bg-surface p-6 shadow-soft lg:col-span-2">
          <div className="pointer-events-none absolute -end-16 -top-16 size-48 rounded-full bg-[radial-gradient(circle,var(--brand-accent)_0%,transparent_70%)] opacity-20" />
          <p className="text-sm text-muted">{t.current}</p>
          {sub ? (
            <>
              <div className="mt-1 flex flex-wrap items-baseline gap-3">
                <h2 className="text-3xl font-bold">{loc(sub.plan.nameI18n, locale) || sub.plan.name}</h2>
                <span className="text-lg text-muted">{money(sub.priceAmount, sub.currency, locale)} / {sub.interval === "YEAR" ? t.yearly : t.monthly}</span>
              </div>
              <ul className="mt-4 flex flex-col gap-1.5 text-sm">
                {sub.status === "TRIALING" && sub.trialEndsAt && <li><Badge tone="violet">{fmt(t.trial, { date: dateOnly(sub.trialEndsAt, locale, tz) })}</Badge></li>}
                {sub.status !== "TRIALING" && (sub.cancelAtPeriodEnd
                  ? <li className="text-amber-700">{fmt(t.cancelsOn, { date: dateOnly(sub.currentPeriodEnd, locale, tz) })}</li>
                  : <li className="text-muted">{fmt(t.renews, { date: dateOnly(sub.currentPeriodEnd, locale, tz) })}</li>)}
                {pending && <li className="text-muted">{fmt(t.pendingDowngrade, { plan: loc(pending.nameI18n, locale) || pending.name, date: dateOnly(sub.currentPeriodEnd, locale, tz) })}</li>}
                {sub.paymentMethodLast4 && <li className="flex items-center gap-1.5 text-muted"><CreditCard className="size-4" /> {fmt(t.card, { brand: (sub.paymentMethodBrand ?? "").toUpperCase(), last4: sub.paymentMethodLast4 })}</li>}
              </ul>
              {canManage && <SubscriptionControls canceling={sub.cancelAtPeriodEnd} t={t} />}
            </>
          ) : (
            <h2 className="mt-1 text-2xl font-bold">{t.noPlan}</h2>
          )}
        </div>

        <div className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
          <h3 className="flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-brand" /> {t.credits}</h3>
          <ul className="mt-4 flex flex-col gap-3">
            {(["GENERATION", "IMAGE", "VIDEO"] as const).map((k) => (
              <li key={k} className="flex items-center justify-between">
                <span className="text-sm text-muted">{t.creditTypes[k]}</span>
                <span className="text-lg font-semibold tabular-nums">{num(credits[k] ?? 0, locale)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {meters.length > 0 && (
        <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
          <h3 className="font-semibold">{t.usage}</h3>
          <p className="text-xs text-muted">{dateOnly(ent.periodStart, locale, tz)} – {dateOnly(ent.periodEnd, locale, tz)}</p>
          <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {meters.map((m) => {
              const f = m.fmt ?? ((n: number) => num(n, locale));
              return (
                <div key={m.label}>
                  <div className="mb-1.5 flex justify-between text-sm">
                    <span>{m.label}</span>
                    <span className="tabular-nums text-muted">{f(m.used)} / {m.max < 0 ? "∞" : f(m.max)}</span>
                  </div>
                  <Progress value={m.used} max={m.max < 0 ? Number.MAX_SAFE_INTEGER : m.max} />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {canManage && (
        <section>
          <h3 className="mb-4 text-lg font-semibold">{sub ? t.changePlan : t.subscribe}</h3>
          <PlanPicker plans={plans} currentKey={sub && sub.status !== "TRIALING" ? sub.plan.key : null} currentPrice={sub?.status === "TRIALING" ? 0 : (sub?.priceAmount ?? 0)} locale={locale} t={t} />
        </section>
      )}

      {canManage && packs.length > 0 && (
        <section>
          <h3 className="mb-4 text-lg font-semibold">{t.buyCredits}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {packs.map((p) => (
              <div key={p.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4 shadow-soft">
                <span className="text-xs font-medium text-brand">{t.creditTypes[p.type]}</span>
                <span className="font-semibold">{loc(p.name, locale) || `${num(p.amount, locale)}`}</span>
                <span className="text-2xl font-bold">{money(p.price, p.currency, locale)}</span>
                <BuyPack packKey={p.key} label={t.buy} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-3xl border border-border bg-surface shadow-soft">
        <h3 className="flex items-center gap-2 border-b border-border px-6 py-4 font-semibold"><Receipt className="size-4" /> {t.invoices}</h3>
        {invoices.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-muted">{t.noInvoices}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-start text-xs text-muted">
                <tr>
                  {[t.invoice.number, t.invoice.date, t.invoice.amount, t.invoice.status, ""].map((h, i) => <th key={i} className="px-6 py-3 text-start font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-6 py-3 font-mono text-xs">{inv.number}</td>
                    <td className="px-6 py-3">{dateOnly(inv.paidAt ?? inv.createdAt, locale, tz)}</td>
                    <td className="px-6 py-3 tabular-nums">{money(inv.amount, inv.currency, locale)}</td>
                    <td className="px-6 py-3"><Badge tone={INVOICE_TONE[inv.status]}>{t.invoiceStatus[inv.status]}</Badge></td>
                    <td className="px-6 py-3 text-end">
                      {inv.documentUrl?.startsWith("https://") && (
                        <a href={inv.documentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline"><FileText className="size-4" /> {t.invoice.download}</a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Banner({ tone, text }: { tone: "ok" | "warn"; text: string }) {
  const Icon = tone === "ok" ? CheckCircle2 : AlertTriangle;
  return (
    <div className={tone === "ok" ? "flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800" : "flex items-center gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800"}>
      <Icon className="size-4 shrink-0" /> {text}
    </div>
  );
}
