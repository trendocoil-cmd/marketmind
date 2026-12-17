"use client";

import { CheckCircle2, Clock } from "lucide-react";
import { useActionState } from "react";
import { requestInstagramAction } from "@/app/app/social/assisted-actions";
import { buttonVariants } from "@/components/ui/button";
import { Field, FormAlert, SubmitButton, fieldError, type FormState } from "@/components/ui/form";

export interface AssistedTexts {
  title: string;
  body: string;
  instagram: string;
  facebook: string;
  facebookHint: string;
  phone: string;
  note: string;
  submit: string;
  sentTitle: string;
  sentBody: string;
  invited: string;
  connectNow: string;
}

/**
 * While the Meta app is in development mode, an owner can't log in until the platform team adds them on Meta.
 * They leave the details here, the team is alerted and gets in touch; once invited they press Connect as usual.
 */
export function AssistedInstagram({ t, pending, connectHref, defaultPhone }: { t: AssistedTexts; pending: boolean; connectHref: string; defaultPhone?: string }) {
  const [state, action] = useActionState(requestInstagramAction, null);
  const e = (n: string) => fieldError(state as FormState, n);
  if (pending || state?.ok) {
    return (
      <div className="flex w-full flex-col items-center gap-3 text-center">
        <p className="flex items-center gap-2 text-lg font-semibold text-emerald-700"><CheckCircle2 className="size-5" />{t.sentTitle}</p>
        <p className="max-w-md text-sm text-muted">{t.sentBody}</p>
        <div className="mt-2 flex flex-col items-center gap-2 rounded-2xl bg-surface-muted/70 px-5 py-4">
          <p className="flex items-center gap-1.5 text-sm text-muted"><Clock className="size-4" />{t.invited}</p>
          <a href={connectHref} className={buttonVariants({ variant: "secondary", size: "sm" })}>{t.connectNow}</a>
        </div>
      </div>
    );
  }
  return (
    <form action={action} className="flex w-full flex-col gap-4 text-start" noValidate>
      <div className="text-center">
        <p className="font-semibold">{t.title}</p>
        <p className="mt-1 text-sm text-muted">{t.body}</p>
      </div>
      <FormAlert state={state as FormState} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.instagram} name="instagram" dir="ltr" placeholder="@your.business" required autoComplete="off" error={e("instagram")} />
        <Field label={t.phone} name="phone" type="tel" dir="ltr" required defaultValue={defaultPhone} error={e("phone")} />
      </div>
      <Field label={t.facebook} name="facebook" dir="ltr" required hint={t.facebookHint} error={e("facebook")} />
      <Field label={t.note} name="note" error={e("note")} />
      <SubmitButton variant="gradient" size="lg">{t.submit}</SubmitButton>
    </form>
  );
}
