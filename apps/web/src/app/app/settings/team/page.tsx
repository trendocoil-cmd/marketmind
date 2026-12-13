import { prisma } from "@marketmind/db";
import { getEntitlements } from "@marketmind/services/entitlements";
import type { Metadata } from "next";
import { fmt } from "@/i18n/messages/define";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";
import { requireBusiness } from "@/lib/session";
import { InviteForm, MemberRow } from "./team-client";

export const metadata: Metadata = { title: "Team" };

export default async function TeamSettingsPage() {
  const ctx = await requireBusiness();
  const locale = await getLocale();
  const [s, dict] = await Promise.all([getMessages("settings", locale), getDictionary(locale)]);
  const t = s.team;
  const [members, ent] = await Promise.all([
    prisma.teamMember.findMany({ where: { businessId: ctx.business.id }, include: { user: { select: { name: true, email: true, avatarUrl: true } } }, orderBy: { createdAt: "asc" } }),
    getEntitlements(ctx.business.id),
  ]);
  const max = ent.limits.team_members ?? 1;
  const canManage = ctx.permissions.includes("team.manage");
  const roles = (["ADMIN", "MARKETING_MANAGER", "VIEWER"] as const).map((r) => ({ value: r, label: dict.role[r], desc: t.roleDesc[r] }));
  return (
    <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{t.title}</h2>
          <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
        </div>
        <span className="text-xs text-muted">{fmt(t.limit, { used: members.length, max: max < 0 ? "∞" : max })}</span>
      </div>
      <ul className="mt-5 flex flex-col divide-y divide-border">
        {members.map((m) => (
          <MemberRow
            key={m.id}
            id={m.id}
            name={m.user.name ?? m.user.email}
            email={m.user.email}
            role={m.role}
            roleLabel={dict.role[m.role]}
            roles={roles}
            editable={canManage && m.role !== "OWNER" && m.userId !== ctx.user.id}
            you={m.userId === ctx.user.id ? t.you : null}
            t={t}
          />
        ))}
      </ul>
      {canManage && (max < 0 || members.length < max) && <InviteForm t={t} roles={roles} />}
    </section>
  );
}
