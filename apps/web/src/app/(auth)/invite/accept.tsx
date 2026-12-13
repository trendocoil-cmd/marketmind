"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { acceptInviteAction } from "../actions";

export function AcceptInvite({ token, label }: { token: string; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-800">{error}</p>}
      <Button variant="gradient" size="lg" loading={pending} onClick={() => start(async () => {
        const r = await acceptInviteAction(token);
        if (r && !r.ok) setError(r.error);
      })}>{label}</Button>
    </div>
  );
}
