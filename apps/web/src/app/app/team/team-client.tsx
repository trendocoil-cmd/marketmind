"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { rerunResearchAction, runInsightAgentAction } from "../content-actions";

/** Refreshes the page while a run is in progress, then stops. */
export function RunWatcher({ runId }: { runId: string }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(async () => {
      const r = await fetch(`/api/runs/${runId}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
      router.refresh();
      if (r && (r.status === "SUCCEEDED" || r.status === "FAILED")) { clearInterval(id); router.replace("/app/team#strategy"); }
    }, 2500);
    return () => clearInterval(id);
  }, [runId, router]);
  return null;
}

export function RerunResearch({ label, runningLabel, kind }: { label: string; runningLabel: string; kind?: "competitors" | "instagram" | "creative" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [run, setRun] = useState<string | null>(null);
  return (
    <>
      {run && <RunWatcher runId={run} />}
      <button disabled={pending || !!run} title={run ? runningLabel : undefined} onClick={() => start(async () => { const r = kind ? await runInsightAgentAction({ kind }) : await rerunResearchAction({}); if (r.ok) { setRun(r.data); router.refresh(); } })}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline disabled:opacity-60">
        <RefreshCw className={pending || run ? "size-3.5 animate-spin" : "size-3.5"} />{label}
      </button>
    </>
  );
}
