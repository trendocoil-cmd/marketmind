"use client";

import { TriangleAlert } from "lucide-react";
import { useActionState, useState } from "react";
import { FormAlert, SubmitButton, type FormState } from "@/components/ui/form";
import { deleteAccountAction, deleteBusinessAction } from "../actions";

export function DangerForm({ kind, title, desc, prompt, expected, button, mismatch }: { kind: "business" | "account"; title: string; desc: string; prompt: string; expected: string; button: string; mismatch: string }) {
  const [state, action] = useActionState(kind === "business" ? deleteBusinessAction : deleteAccountAction, null);
  const [value, setValue] = useState("");
  const match = value.trim() === expected.trim();
  return (
    <form action={action} className="flex flex-col gap-4 rounded-3xl border border-red-200 bg-red-50/40 p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-red-700"><TriangleAlert className="size-5" /> {title}</h2>
      <p className="text-sm text-red-900/80">{desc}</p>
      <FormAlert state={state as FormState} />
      <label className="flex flex-col gap-1.5 text-sm">
        {prompt}
        <input name="confirm" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" className="h-11 rounded-xl border border-red-200 bg-surface px-3" />
      </label>
      {value && !match && <p className="text-xs text-red-700">{mismatch}</p>}
      <SubmitButton variant="danger" disabled={!match} className="self-start">{button}</SubmitButton>
    </form>
  );
}
