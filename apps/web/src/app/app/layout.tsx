import { daysUntil } from "@/lib/dates";
import { prisma } from "@marketmind/db";
import { getCreditBalances, getEntitlements } from "@marketmind/services/entitlements";
import { mediaUrl } from "@marketmind/services/media";
import { brandReadiness } from "@marketmind/services/agents/brand";
import { Banner, VerifyEmailBanner } from "@/components/shell/banner";
import { Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { fmt } from "@/i18n/messages/define";
import { getLocale, getMessages } from "@/i18n/server";
import { isPlatformAdmin, requireBusiness } from "@/lib/session";

export default async function AppLayout({ children }: LayoutProps<"/app">) {
  const ctx = await requireBusiness();
  const t = await getMessages("app");
  // Keep the account's language in step with the interface (used to pre-translate AI plans and reports).
  const uiLocale = await getLocale();
  if (ctx.user.locale !== uiLocale) await prisma.user.update({ where: { id: ctx.user.id }, data: { locale: uiLocale } }).catch(() => undefined);
  const [ent, credits, notifications, unread, igIssue, logo, profile] = await Promise.all([
    getEntitlements(ctx.business.id),
    getCreditBalances(ctx.business.id),
    prisma.notification.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: "desc" }, take: 8 }),
    prisma.notification.count({ where: { userId: ctx.user.id, readAt: null } }),
    prisma.socialConnection.findFirst({ where: { businessId: ctx.business.id, status: { in: ["EXPIRED", "ERROR", "REVOKED"] } }, select: { id: true } }),
    ctx.business.logoMediaId ? prisma.mediaFile.findUnique({ where: { id: ctx.business.logoMediaId } }) : null,
    prisma.businessProfile.findUnique({ where: { businessId: ctx.business.id }, select: { products: true, services: true } }),
  ]);
  const named = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && "name" in x && x.name) : []) as { name: string }[];
  const brandIncomplete = !brandReadiness({ business: ctx.business, products: named(profile?.products), services: named(profile?.services) }).ready;
  const canBill = ctx.permissions.includes("billing.manage");
  const daysLeft = daysUntil(ent.periodEnd);
  const nav = { allowed: ctx.permissions, groups: t.shell.groups, adminLabel: t.shell.adminPanel, isAdmin: isPlatformAdmin(ctx.user.systemRole) };

  return (
    <div className="flex min-h-dvh">
      <Sidebar {...nav} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          user={{ name: ctx.user.name, email: ctx.user.email, avatarUrl: ctx.user.avatarUrl }}
          business={{ id: ctx.business.id, name: ctx.business.name, logoUrl: logo ? await mediaUrl(logo).catch(() => null) : null }}
          businesses={ctx.memberships.map((m) => ({ id: m.businessId, name: m.business.name, role: m.role }))}
          credits={credits.GENERATION + credits.IMAGE + credits.VIDEO}
          notifications={notifications.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, createdAt: n.createdAt.toISOString(), readAt: n.readAt?.toISOString() ?? null }))}
          unread={unread}
          nav={nav}
          labels={{ helpCenter: t.shell.helpCenter }}
        />
        {ent.status === "past_due" && <Banner tone="danger" text={t.shell.pastDue} cta={canBill ? t.shell.pastDueCta : undefined} href="/app/billing" />}
        {ent.status === "none" && <Banner tone="warning" text={t.shell.noPlan} cta={canBill ? t.shell.noPlanCta : undefined} href="/app/billing" />}
        {ent.status === "trialing" && daysLeft <= 5 && <Banner tone="info" text={fmt(t.shell.trialBanner, { days: daysLeft })} cta={canBill ? t.shell.trialCta : undefined} href="/app/billing" />}
        {brandIncomplete && <Banner tone="warning" text={t.shell.brandIncomplete} cta={ctx.permissions.includes("brand.edit") ? t.shell.brandIncompleteCta : undefined} href="/app/settings" />}
        {igIssue && <Banner tone="warning" text={t.shell.igExpired} cta={t.shell.igCta} href="/app/social" />}
        {!ctx.user.emailVerifiedAt && <VerifyEmailBanner text={t.shell.verifyEmail} resend={t.shell.resend} resent={t.shell.resent} />}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
