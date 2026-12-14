import { prisma, type Prisma } from "@marketmind/db";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/primitives";
import { getLocale, getMessages } from "@/i18n/server";
import { dateOnly } from "@/lib/format";
import { grantCreditsAction, grantPlanAction, suspendBusinessAction } from "../actions";
import { AForm } from "../admin-form";
import { Panel, SearchBox, Table, input, td } from "../ui";

export default async function AdminBusinesses({ searchParams }: PageProps<"/admin/businesses">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const locale = await getLocale();
  const t = await getMessages("admin", locale);
  const b = t.businesses;
  const where: Prisma.BusinessWhereInput = { deletedAt: null, ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { members: { some: { user: { email: { contains: q, mode: "insensitive" } } } } }] } : {}) };
  const [rows, plans] = await Promise.all([
    prisma.business.findMany({
      where, orderBy: { createdAt: "desc" }, take: 100,
      include: {
        members: { where: { role: "OWNER" }, include: { user: { select: { email: true } } }, take: 1 },
        subscriptions: { where: { status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } }, include: { plan: true }, take: 1, orderBy: { createdAt: "desc" } },
        _count: { select: { contentItems: true } },
      },
    }),
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" }, select: { key: true, name: true } }),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.nav.businesses} actions={<SearchBox q={q} placeholder={t.common.search} action="/admin/businesses" />} />
      <Panel>
        <Table head={[b.name, b.owner, b.plan, b.content, b.created, t.common.actions]} empty={rows.length === 0 && t.common.none}>
          {rows.map((r) => {
            const sub = r.subscriptions[0];
            return (
              <tr key={r.id} className="align-top">
                <td className={td}>
                  <p className="font-medium">{r.name}</p>
                  {r.suspendedAt && <Badge tone="red">{b.suspended}</Badge>}
                  {!r.onboardingCompleted && <Badge tone="amber">onboarding</Badge>}
                </td>
                <td className={td} dir="ltr">{r.members[0]?.user.email ?? "—"}</td>
                <td className={td}>{sub ? <Badge tone={sub.status === "PAST_DUE" ? "red" : sub.status === "TRIALING" ? "violet" : "emerald"}>{sub.plan.name} · {sub.status}</Badge> : "—"}</td>
                <td className={td}>{r._count.contentItems}</td>
                <td className={td}>{dateOnly(r.createdAt, locale)}</td>
                <td className={td}>
                  <div className="flex flex-col gap-2">
                    <AForm action={suspendBusinessAction} inline submit={r.suspendedAt ? b.unsuspend : b.suspend} variant={r.suspendedAt ? "secondary" : "danger"} confirm={r.suspendedAt ? undefined : `${b.suspend}: ${r.name}?`}>
                      <input type="hidden" name="businessId" value={r.id} />
                      <input type="hidden" name="suspend" value={r.suspendedAt ? "0" : "1"} />
                    </AForm>
                    <AForm action={grantPlanAction} inline submit={b.grant} variant="secondary" saved="✓">
                      <input type="hidden" name="businessId" value={r.id} />
                      <select name="planKey" className={input}>{plans.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select>
                      <input name="months" type="number" min={1} max={36} defaultValue={1} className={`${input} w-16`} aria-label={b.months} />
                    </AForm>
                    <AForm action={grantCreditsAction} inline submit={b.grantCredits} variant="secondary" saved="✓">
                      <input type="hidden" name="businessId" value={r.id} />
                      <select name="type" className={input}><option>GENERATION</option><option>IMAGE</option><option>VIDEO</option></select>
                      <input name="amount" type="number" min={1} defaultValue={50} className={`${input} w-20`} aria-label={b.amount} />
                    </AForm>
                  </div>
                </td>
              </tr>
            );
          })}
        </Table>
      </Panel>
      <p className="text-xs text-muted"><Link href="/admin/profitability" className="underline">{t.nav.profitability}</Link></p>
    </div>
  );
}
