"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { disconnectSocialAction } from "../growth-actions";

export function DisconnectButton({ id, label, confirmText }: { id: string; label: string; confirmText: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="text-danger"
        loading={pending}
        onClick={() => {
          if (!window.confirm(confirmText)) return;
          start(async () => {
            const r = await disconnectSocialAction({ id });
            if (!r.ok) setError(r.error);
            else router.refresh();
          });
        }}
      >
        {label}
      </Button>
      {error && <span className="w-full text-xs text-danger">{error}</span>}
    </>
  );
}
