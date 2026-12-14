"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Sparkles } from "lucide-react";
import { planMonthAction } from "./content-actions";

export function PlanMonthButton({ label, month, className }: { label: string; month: string; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      disabled={pending}
      onClick={() => start(async () => { const r = await planMonthAction({ month }); if (r.ok) router.push(`/app/team?run=${r.data}`); })}
      className={className ?? "inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-brand-700 shadow-soft transition hover:bg-white/90 disabled:opacity-70"}
    >
      <Sparkles className={pending ? "size-4 animate-spin" : "size-4"} /> {label}
    </button>
  );
}
