"use client";

import { useActionState } from "react";
import { Field, FormAlert, SubmitButton, fieldError, type FormState } from "@/components/ui/form";
import { Label, Textarea } from "@/components/ui/primitives";
import type { Messages } from "@/i18n/messages";
import { contactAction } from "./actions";

export function ContactForm({ t, d }: { t: Messages<"legal">["contact"]; d: { name: string; email: string } }) {
  const [state, action] = useActionState(contactAction, null);
  const e = (n: string) => fieldError(state as FormState, n);
  if (state?.ok) return <div className="self-start"><FormAlert state={state as FormState} success={t.sent} /></div>;
  return (
    <form action={action} className="flex flex-col gap-5 rounded-3xl border border-border bg-surface p-6 shadow-soft sm:p-8" noValidate>
      <FormAlert state={state as FormState} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t.name} name="name" defaultValue={d.name} required error={e("name")} />
        <Field label={t.email} name="email" type="email" dir="ltr" defaultValue={d.email} required error={e("email")} />
      </div>
      <Field label={t.subject} name="subject" required error={e("subject")} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="f-message">{t.message}</Label>
        <Textarea id="f-message" name="message" rows={6} required />
        {e("message") && <p className="text-xs text-danger">{e("message")}</p>}
      </div>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <SubmitButton variant="gradient" size="lg">{t.send}</SubmitButton>
    </form>
  );
}
