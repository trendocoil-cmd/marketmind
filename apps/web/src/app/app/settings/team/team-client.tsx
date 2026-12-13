"use client";

import { useActionState } from "react";
import { FormAlert, SubmitButton, type FormState } from "@/components/ui/form";
import type { Messages } from "@/i18n/messages";
import { changeRoleAction, inviteAction, removeMemberAction } from "../actions";

type T = Messages<"settings">["team"];
type Role = { value: string; label: string; desc: string };

export function InviteForm({ t, roles }: { t: T; roles: Role[] }) {
  const [state, action] = useActionState(inviteAction, null);
  return (
    <form action={action} className="mt-6 flex flex-col gap-3 rounded-2xl bg-surface-muted/60 p-4">
      <FormAlert state={state as FormState} success={t.invited} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <input name="email" type="email" required placeholder={t.email} aria-label={t.email} dir="ltr" className="h-11 flex-1 rounded-xl border border-border bg-surface px-3 text-sm" />
        <select name="role" defaultValue="MARKETING_MANAGER" aria-label={t.role} className="h-11 rounded-xl border border-border bg-surface px-3 text-sm">
          {roles.map((r) => <option key={r.value} value={r.value}>{r.label} — {r.desc}</option>)}
        </select>
        <SubmitButton>{t.invite}</SubmitButton>
      </div>
    </form>
  );
}

export function MemberRow({ id, name, email, role, roleLabel, roles, editable, you, t }: { id: string; name: string; email: string; role: string; roleLabel: string; roles: Role[]; editable: boolean; you: string | null; t: T }) {
  const [roleState, roleAction] = useActionState(changeRoleAction, null);
  const [rmState, rmAction] = useActionState(removeMemberAction, null);
  const err = (roleState && !roleState.ok ? roleState.error : null) ?? (rmState && !rmState.ok ? rmState.error : null);
  return (
    <li className="flex flex-wrap items-center gap-3 py-3.5">
      <span className="grid size-10 place-items-center rounded-full bg-brand-50 font-semibold text-brand">{name.slice(0, 1).toUpperCase()}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{name} {you && <span className="text-xs text-muted">({you})</span>}</p>
        <p className="truncate text-xs text-muted" dir="ltr">{email}</p>
      </div>
      {editable ? (
        <>
          <form action={roleAction}>
            <input type="hidden" name="memberId" value={id} />
            <select name="role" defaultValue={role} onChange={(e) => e.currentTarget.form?.requestSubmit()} aria-label={t.role} className="h-9 rounded-lg border border-border bg-surface px-2 text-sm">
              {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </form>
          <form action={rmAction} onSubmit={(e) => { if (!window.confirm(t.removeConfirm)) e.preventDefault(); }}>
            <input type="hidden" name="memberId" value={id} />
            <button type="submit" className="rounded-lg px-2 py-1.5 text-sm text-danger hover:bg-red-50">{t.remove}</button>
          </form>
        </>
      ) : (
        <span className="rounded-full bg-surface-muted px-2.5 py-1 text-xs">{roleLabel}</span>
      )}
      {err && <p className="w-full text-xs text-danger" role="alert">{err}</p>}
    </li>
  );
}
