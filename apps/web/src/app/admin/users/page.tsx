import { prisma, type Prisma } from "@marketmind/db";
import { PageHeader } from "@/components/ui/page";
import { Badge } from "@/components/ui/primitives";
import { getLocale, getMessages } from "@/i18n/server";
import { dateOnly, relativeTime } from "@/lib/format";
import { requireAdmin } from "@/lib/session";
import { setUserRoleAction, setUserStatusAction } from "../actions";
import { AForm } from "../admin-form";
import { Panel, SearchBox, Table, input, td } from "../ui";

export default async function AdminUsers({ searchParams }: PageProps<"/admin/users">) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const locale = await getLocale();
  const t = await getMessages("admin", locale);
  const u = t.users;
  const where: Prisma.UserWhereInput = { status: { not: "DELETED" }, ...(q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } : {}) };
  const rows = await prisma.user.findMany({ where, orderBy: { createdAt: "desc" }, take: 100, include: { _count: { select: { memberships: true } } } });
  const isSuper = me.user.systemRole === "SUPER_ADMIN";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.nav.users} actions={<SearchBox q={q} placeholder={t.common.search} action="/admin/users" />} />
      <Panel>
        <Table head={[u.name, u.email, u.role, u.status, u.lastLogin, t.common.created, t.common.actions]} empty={rows.length === 0 && t.common.none}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={td}>{r.name ?? "—"} <span className="text-xs text-muted">({r._count.memberships})</span></td>
              <td className={td} dir="ltr">{r.email} {r.emailVerifiedAt && "✓"}</td>
              <td className={td}>{r.systemRole !== "USER" ? <Badge tone="violet">{r.systemRole}</Badge> : "USER"}</td>
              <td className={td}><Badge tone={r.status === "ACTIVE" ? "emerald" : "red"}>{r.status}</Badge></td>
              <td className={td}>{r.lastLoginAt ? relativeTime(r.lastLoginAt, locale) : "—"}</td>
              <td className={td}>{dateOnly(r.createdAt, locale)}</td>
              <td className={td}>
                {isSuper && r.id !== me.user.id && (
                  <div className="flex flex-wrap gap-2">
                    <AForm action={setUserStatusAction} inline submit={r.status === "ACTIVE" ? u.suspend : u.activate} variant={r.status === "ACTIVE" ? "danger" : "secondary"} confirm={r.status === "ACTIVE" ? `${u.suspend}: ${r.email}?` : undefined}>
                      <input type="hidden" name="userId" value={r.id} />
                      <input type="hidden" name="status" value={r.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"} />
                    </AForm>
                    <AForm action={setUserRoleAction} inline submit={u.makeAdmin} variant="secondary" saved="✓">
                      <input type="hidden" name="userId" value={r.id} />
                      <select name="role" defaultValue={r.systemRole} className={input}><option>USER</option><option>SUPPORT</option><option>SUPER_ADMIN</option></select>
                    </AForm>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Panel>
    </div>
  );
}
