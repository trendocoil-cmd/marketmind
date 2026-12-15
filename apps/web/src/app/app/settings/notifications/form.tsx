"use client";

import { useActionState } from "react";
import { FormAlert, SubmitButton, type FormState } from "@/components/ui/form";
import type { Messages } from "@/i18n/messages";
import { saveNotificationPrefsAction, type PrefType } from "../actions";

export function PrefsForm({ t, save, saved, types, on, hasPhone }: { t: Messages<"settings">["notifications"]; save: string; saved: string; types: PrefType[]; on: string[]; hasPhone: boolean }) {
  const [state, action] = useActionState(saveNotificationPrefsAction, null);
  return (
    <form action={action} className="flex flex-col gap-5 rounded-3xl border border-border bg-surface p-6 shadow-soft">
      <div>
        <h2 className="text-lg font-semibold">{t.title}</h2>
        <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
      </div>
      <FormAlert state={state as FormState} success={saved} />
      <input type="hidden" name="types" value={types.join(",")} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted">
              <th className="py-2 text-start font-medium" />
              <th className="w-20 py-2 font-medium">{t.channels.PUSH}</th>
              <th className="w-20 py-2 font-medium">{t.channels.EMAIL}</th>
              <th className="w-20 py-2 font-medium">{t.channels.WHATSAPP}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {types.map((type) => (
              <tr key={type}>
                <td className="py-3">{t.types[type]}</td>
                {(["PUSH", "EMAIL", "WHATSAPP"] as const).map((ch) => (
                  <td key={ch} className="py-3 text-center">
                    <input type="checkbox" name="on[]" value={`${type}:${ch}`} defaultChecked={on.includes(`${type}:${ch}`)} aria-label={`${t.types[type]} — ${t.channels[ch]}`} className="size-4 accent-[var(--brand)]" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!hasPhone && <p className="text-xs text-muted">{t.whatsappNeedsPhone}</p>}
      <div className="flex justify-end border-t border-border pt-5"><SubmitButton>{save}</SubmitButton></div>
    </form>
  );
}
