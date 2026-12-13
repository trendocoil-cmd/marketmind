"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormAlert, SubmitButton, fieldError, type FormState } from "@/components/ui/form";
import { LOCALE_LABELS, LOCALES } from "@/i18n/config";
import type { Messages } from "@/i18n/messages";
import { changePasswordAction, signOutOthersAction, updateAccountAction } from "../actions";

type T = Messages<"settings">["account"];

export function AccountForm({ t, d, save, saved }: { t: T; d: { name: string; email: string; phone: string; locale: string }; save: string; saved: string }) {
  const [state, action] = useActionState(updateAccountAction, null);
  const e = (n: string) => fieldError(state as FormState, n);
  return (
    <form action={action} className="flex flex-col gap-5 rounded-3xl border border-border bg-surface p-6 shadow-soft">
      <h2 className="text-lg font-semibold">{t.title}</h2>
      <FormAlert state={state as FormState} success={saved} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t.name} name="name" defaultValue={d.name} required error={e("name")} />
        <Field label={t.email} name="email_ro" defaultValue={d.email} readOnly disabled dir="ltr" />
        <Field label={t.phone} name="phone" type="tel" dir="ltr" defaultValue={d.phone} placeholder="+972..." error={e("phone")} />
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t.language}
          <select name="locale" defaultValue={d.locale} className="h-11 rounded-xl border border-border bg-surface px-3 font-normal">
            {LOCALES.map((l) => <option key={l} value={l}>{LOCALE_LABELS[l]}</option>)}
          </select>
        </label>
      </div>
      <div className="flex justify-end border-t border-border pt-5"><SubmitButton>{save}</SubmitButton></div>
    </form>
  );
}

export function PasswordForm({ t, hasPassword }: { t: T; hasPassword: boolean }) {
  const [state, action] = useActionState(changePasswordAction, null);
  if (!hasPassword) {
    return (
      <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
        <h2 className="text-lg font-semibold">{t.password}</h2>
        <p className="mt-2 text-sm text-muted">{t.noPassword} <Link href="/forgot-password" className="text-brand hover:underline">→</Link></p>
      </section>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-5 rounded-3xl border border-border bg-surface p-6 shadow-soft">
      <h2 className="text-lg font-semibold">{t.password}</h2>
      <FormAlert state={state as FormState} success={t.passwordChanged} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t.currentPassword} name="current" type="password" autoComplete="current-password" required />
        <Field label={t.newPassword} name="next" type="password" autoComplete="new-password" minLength={8} required error={fieldError(state as FormState, "next")} />
      </div>
      <div className="flex justify-end border-t border-border pt-5"><SubmitButton>{t.changePassword}</SubmitButton></div>
    </form>
  );
}

export function SignOutOthers({ t }: { t: T }) {
  const [state, action] = useActionState(signOutOthersAction, null);
  return (
    <form action={action} className="mt-4 flex flex-col gap-3">
      <FormAlert state={state as FormState} success={t.signedOut} />
      <SubmitButton variant="secondary" className="self-start">{t.signOutOthers}</SubmitButton>
    </form>
  );
}
