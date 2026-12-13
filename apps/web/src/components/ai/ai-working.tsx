"use client";

import { AGENTS } from "@marketmind/core/config/agents";
import { CheckCircle2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AgentIcon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { cn } from "@/lib/cn";

type RunState = { status: string; activeAgent: string | null; activeMsg: string | null };

/** Live "your AI team is working" view: polls the agent run and animates the team. */
export function AiWorking({ runId, locale, title, subtitle, steps, doneTitle, doneSubtitle, failed, goLabel, goHref }: {
  runId: string; locale: Locale; title: string; subtitle: string; steps: string[]; doneTitle: string; doneSubtitle: string; failed: string; goLabel: string; goHref: string;
}) {
  const [run, setRun] = useState<RunState>({ status: "QUEUED", activeAgent: null, activeMsg: null });
  const [tick, setTick] = useState(0);
  const done = run.status === "SUCCEEDED";
  const isFailed = run.status === "FAILED";

  useEffect(() => {
    if (done) return;
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch(`/api/runs/${runId}`, { cache: "no-store" });
        if (res.ok && alive) setRun(await res.json());
      } catch { /* keep polling */ }
    };
    void poll();
    const id = setInterval(() => { void poll(); setTick((x) => x + 1); }, 1800);
    return () => { alive = false; clearInterval(id); };
  }, [runId, done]);

  const agent = AGENTS.find((a) => a.key === run.activeAgent) ?? AGENTS[tick % 6];
  const stepIdx = done ? steps.length : Math.min(Math.floor(tick / 2), steps.length - 1);

  return (
    <div className="flex flex-col items-center gap-8 text-center">
      <div className="relative">
        <span className={cn("grid size-24 place-items-center rounded-3xl text-white shadow-lift transition-colors", done ? "bg-emerald-500" : "animate-pulse-ring bg-[linear-gradient(135deg,var(--brand),var(--brand-accent))]")}>
          {done ? <CheckCircle2 className="size-11" /> : <AgentIcon name={agent?.icon ?? "Sparkles"} className="size-10" />}
        </span>
        {!done && <Sparkles className="absolute -end-3 -top-3 size-6 animate-float text-amber-400" />}
      </div>
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{done ? doneTitle : title}</h1>
        <p className="mt-2 text-muted">{done ? doneSubtitle : isFailed ? failed : subtitle}</p>
        {!done && agent && <p className="mt-4 text-sm font-medium text-brand">{run.activeMsg && run.activeAgent ? agent.working[locale] : steps[stepIdx]}</p>}
      </div>
      <ol className="flex w-full max-w-md flex-col gap-2 text-start">
        {steps.map((s, i) => (
          <li key={s} className={cn("flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm transition", i < stepIdx ? "text-foreground" : i === stepIdx ? "bg-brand-50 font-medium text-brand-700" : "text-muted/60")}>
            {i < stepIdx ? <CheckCircle2 className="size-4 text-emerald-500" /> : <span className={cn("size-4 rounded-full border-2", i === stepIdx ? "animate-spin border-brand border-t-transparent" : "border-border")} />}
            {s}
          </li>
        ))}
      </ol>
      <Link href={goHref} className={buttonVariants({ variant: done ? "gradient" : "secondary", size: "lg" })}>{goLabel}</Link>
    </div>
  );
}
