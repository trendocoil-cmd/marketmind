"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import type { ActionResult } from "@/lib/action";
import { cn } from "@/lib/cn";
import { SubmitButton } from "@/components/ui/form";

type Act<T> = (prev: ActionResult<T> | null, fd: FormData) => Promise<ActionResult<T>>;

/** Compact admin form: inline status, optional confirm, server action passed from a server component. */
export function AForm<T>({ action, children, submit, saved, confirm, className, variant = "primary", inline }: {
  action: Act<T>; children?: ReactNode; submit: string; saved?: string; confirm?: string; className?: string; variant?: "primary" | "secondary" | "danger" | "ghost"; inline?: boolean;
}) {
  const [state, run] = useActionState(action, null);
  return (
    <form
      action={run}
      onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}
      className={cn(inline ? "inline-flex flex-wrap items-center gap-2" : "flex flex-col gap-3", className)}
    >
      {children}
      <div className="inline-flex items-center gap-2">
        <SubmitButton size="sm" variant={variant}>{submit}</SubmitButton>
        {state?.ok && saved && <span className="text-xs text-emerald-700">{saved}</span>}
        {state && !state.ok && <span className="text-xs text-danger" role="alert">{state.error}</span>}
      </div>
    </form>
  );
}
