"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormAlert, SubmitButton, fieldError } from "@/components/ui/form";
import type { Messages } from "@/i18n/messages";
import { forgotPasswordAction, loginAction, resetPasswordAction, signupAction } from "./actions";

type T = Messages<"auth">;

export function LoginForm({ t, next, notice }: { t: T; next?: string; notice?: string }) {
  const [state, action] = useActionState(loginAction, null);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {notice && !state && <FormAlert state={{ ok: true, message: notice }} />}
      <FormAlert state={state} />
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label={t.fields.email} name="email" type="email" autoComplete="email" required dir="ltr" error={fieldError(state, "email")} />
      <Field label={t.fields.password} name="password" type="password" autoComplete="current-password" required dir="ltr" error={fieldError(state, "password")} />
      <div className="-mt-1 text-end">
        <Link href="/forgot-password" className="text-sm font-medium text-brand hover:underline">{t.login.forgot}</Link>
      </div>
      <SubmitButton variant="gradient" size="lg" className="w-full">{t.login.submit}</SubmitButton>
    </form>
  );
}

export function SignupForm({ t, next, plan, refCode }: { t: T; next?: string; plan?: string; refCode?: string }) {
  const [state, action] = useActionState(signupAction, null);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormAlert state={state} />
      <input type="hidden" name="next" value={next ?? ""} />
      <input type="hidden" name="plan" value={plan ?? ""} />
      <input type="hidden" name="ref" value={refCode ?? ""} />
      <Field label={t.fields.name} name="name" autoComplete="name" required error={fieldError(state, "name")} />
      <Field label={t.fields.email} name="email" type="email" autoComplete="email" required dir="ltr" error={fieldError(state, "email")} />
      <Field label={t.fields.password} name="password" type="password" autoComplete="new-password" required minLength={8} dir="ltr" hint={t.fields.passwordHint} error={fieldError(state, "password")} />
      <SubmitButton variant="gradient" size="lg" className="w-full">{t.signup.submit}</SubmitButton>
    </form>
  );
}

export function ForgotForm({ t }: { t: T }) {
  const [state, action] = useActionState(forgotPasswordAction, null);
  if (state?.ok) return <FormAlert state={state} success={t.forgot.sent} />;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormAlert state={state} />
      <Field label={t.fields.email} name="email" type="email" autoComplete="email" required dir="ltr" error={fieldError(state, "email")} />
      <SubmitButton variant="gradient" size="lg" className="w-full">{t.forgot.submit}</SubmitButton>
    </form>
  );
}

export function ResetForm({ t, token }: { t: T; token: string }) {
  const [state, action] = useActionState(resetPasswordAction, null);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormAlert state={state} />
      <input type="hidden" name="token" value={token} />
      <Field label={t.fields.newPassword} name="password" type="password" autoComplete="new-password" required minLength={8} dir="ltr" hint={t.fields.passwordHint} error={fieldError(state, "password")} />
      <SubmitButton variant="gradient" size="lg" className="w-full">{t.reset.submit}</SubmitButton>
    </form>
  );
}
