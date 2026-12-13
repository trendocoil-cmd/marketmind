"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { generateReportAction } from "../growth-actions";

export function GenerateReport({ month, label }: { month: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      {error && <span className="text-sm text-danger" role="alert">{error}</span>}
      <Button size="sm" variant="secondary" loading={pending} onClick={() => start(async () => {
        const r = await generateReportAction({ month });
        if (!r.ok) return setError(r.error);
        router.push(`/app/analytics/reports/${r.data.month}`);
      })}>{label}</Button>
    </div>
  );
}
