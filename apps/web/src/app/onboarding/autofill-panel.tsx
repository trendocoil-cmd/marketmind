"use client";

import { AlertCircle, CheckCircle2, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Messages } from "@/i18n/messages";
import { cn } from "@/lib/cn";
import { startAutofill } from "./actions";

type T = Messages<"onboarding">["autofill"];
type Status = "idle" | "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";

/** Agent progress messages (English, set by the worker) → localized step labels. */
function stepLabel(t: T, msg: string | null) {
  if (!msg) return t.running;
  if (/scann/i.test(msg)) return t.scan;
  if (/research/i.test(msg)) return t.research;
  if (/fill/i.test(msg)) return t.fill;
  return t.running;
}

/**
 * "Let AI fill this in": starts the Brand Manager auto-fill and follows it live. When it finishes the page
 * re-renders on the server, so the forms below remount with the filled values (they're keyed by updatedAt).
 */
export function AutofillPanel({ t, run }: { t: T; run: { id: string; status: string } | null }) {
  const router = useRouter();
  const [runId, setRunId] = useState(run?.id ?? null);
  const [status, setStatus] = useState<Status>((run?.status as Status) ?? "idle");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Only announce "done" for a run the owner watched finish, not a run that finished last week.
  const watched = useRef(run?.status === "QUEUED" || run?.status === "RUNNING");
  const active = status === "QUEUED" || status === "RUNNING";
  // If the owner typed while the agent worked, don't reload the forms under their fingers: offer a button instead.
  const typed = useRef(false);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    if (!active) return;
    const mark = () => { typed.current = true; };
    document.addEventListener("input", mark);
    return () => document.removeEventListener("input", mark);
  }, [active]);

  useEffect(() => {
    if (!runId || !active) return;
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch(`/api/runs/${runId}`, { cache: "no-store" });
        if (!res.ok || !alive) return;
        const r = (await res.json()) as { status: Status; progressMsg: string | null };
        setMsg(r.progressMsg);
        setStatus(r.status);
        if (r.status === "SUCCEEDED") {
          if (typed.current) setWaiting(true);
          else router.refresh();
        }
      } catch { /* keep polling */ }
    };
    void poll();
    const id = setInterval(poll, 2500);
    return () => { alive = false; clearInterval(id); };
  }, [runId, active, router]);

  const begin = (replace = false) =>
    start(async () => {
      if (replace && !window.confirm(t.replaceConfirm)) return;
      setError(null);
      const r = await startAutofill({ replace });
      if (!r.ok) return setError(r.error);
      watched.current = true;
      setRunId(r.data.runId);
      setStatus("QUEUED");
      setMsg(null);
    });

  const done = status === "SUCCEEDED" && watched.current;
  return (
    <section aria-live="polite" className={cn("rounded-2xl border p-4 sm:p-5", done ? "border-emerald-200 bg-emerald-50/60" : "border-border bg-surface-muted/60")}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", done ? "bg-emerald-100 text-emerald-700" : "bg-brand-50 text-brand-700")}>
          {active ? <Loader2 className="size-5 animate-spin" /> : done ? <CheckCircle2 className="size-5" /> : <Sparkles className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{active ? stepLabel(t, msg) : waiting ? t.ready : done ? t.done : t.title}</p>
          <p className="mt-0.5 text-sm text-muted">{active ? t.eta : status === "FAILED" ? t.failed : done ? null : t.body}</p>
          {error && <p className="mt-1 flex items-center gap-1.5 text-sm text-danger"><AlertCircle className="size-4" />{error}</p>}
        </div>
        {waiting && (
          <Button type="button" variant="primary" onClick={() => { setWaiting(false); typed.current = false; router.refresh(); }} className="shrink-0">{t.show}</Button>
        )}
        {!active && !waiting && (
          <div className="flex shrink-0 flex-wrap gap-2">
            {status !== "idle" && (
              <Button type="button" variant="ghost" onClick={() => begin(true)} disabled={pending}>
                <RefreshCw className="size-4" />
                {t.replace}
              </Button>
            )}
            <Button type="button" variant={status === "idle" || status === "FAILED" ? "primary" : "secondary"} onClick={() => begin()} disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              {status === "idle" ? t.cta : t.again}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
