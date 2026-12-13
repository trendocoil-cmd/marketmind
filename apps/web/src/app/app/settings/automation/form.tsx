"use client";

import { Lock } from "lucide-react";
import { useActionState } from "react";
import { FormAlert, SubmitButton, type FormState } from "@/components/ui/form";
import type { Messages } from "@/i18n/messages";
import { cn } from "@/lib/cn";
import { saveAutomationAction } from "../actions";

type T = Messages<"settings">["automation"];
type Toggle = "requireOwnerApproval" | "allowTeamApproval" | "autoGenerateMonthly" | "autoSchedule" | "autoAnalyze" | "autoNextMonthPlan" | "autoNotifyApproval" | "whatsappApprovals";
type D = Record<Toggle, boolean> & { approvalMode: "ALWAYS_REQUIRE" | "AUTO_PUBLISH_APPROVED_TEMPLATES"; defaultPostTime: string; timezone: string };

const TOGGLES: Toggle[] = ["autoGenerateMonthly", "autoSchedule", "autoAnalyze", "autoNextMonthPlan", "autoNotifyApproval", "allowTeamApproval", "requireOwnerApproval", "whatsappApprovals"];

export function AutomationForm({ t, d, save, saved, whatsappAllowed, timezones }: { t: T; d: D; save: string; saved: string; whatsappAllowed: boolean; timezones: string[] }) {
  const [state, action] = useActionState(saveAutomationAction, null);
  return (
    <form action={action} className="flex flex-col gap-6 rounded-3xl border border-border bg-surface p-6 shadow-soft">
      <div>
        <h2 className="text-lg font-semibold">{t.title}</h2>
        <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
      </div>
      <FormAlert state={state as FormState} success={saved} />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t.approvalMode}</legend>
        {(["ALWAYS_REQUIRE", "AUTO_PUBLISH_APPROVED_TEMPLATES"] as const).map((m) => (
          <label key={m} className="flex cursor-pointer gap-3 rounded-2xl border border-border p-4 has-[:checked]:border-brand has-[:checked]:bg-brand-50/50">
            <input type="radio" name="approvalMode" value={m} defaultChecked={d.approvalMode === m} className="mt-1 accent-[var(--brand)]" />
            <span>
              <span className="block font-medium">{t.modes[m].title}</span>
              <span className="block text-sm text-muted">{t.modes[m].desc}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border">
        {TOGGLES.map((k) => {
          const locked = k === "whatsappApprovals" && !whatsappAllowed;
          return (
            <li key={k}>
              <label className={cn("flex items-center justify-between gap-4 px-4 py-3.5", locked ? "opacity-60" : "cursor-pointer")}>
                <span className="text-sm">
                  {t[k]}
                  {locked && <span className="ms-2 inline-flex items-center gap-1 text-xs text-muted"><Lock className="size-3" /> {t.whatsappLocked}</span>}
                </span>
                <input type="checkbox" name={k} defaultChecked={d[k]} disabled={locked} className="peer sr-only" />
                <span aria-hidden className="relative h-6 w-11 shrink-0 rounded-full bg-border transition peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand/40 after:absolute after:start-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5 rtl:peer-checked:after:-translate-x-5" />
              </label>
            </li>
          );
        })}
      </ul>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t.defaultPostTime}
          <input type="time" name="defaultPostTime" defaultValue={d.defaultPostTime} dir="ltr" className="h-11 rounded-xl border border-border bg-surface px-3 font-normal" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t.timezone}
          <select name="timezone" defaultValue={d.timezone} dir="ltr" className="h-11 rounded-xl border border-border bg-surface px-3 font-normal">
            {timezones.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </label>
      </div>
      <div className="flex justify-end border-t border-border pt-5"><SubmitButton>{save}</SubmitButton></div>
    </form>
  );
}
