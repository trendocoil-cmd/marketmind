"use client";

import { AlertTriangle, Info, Mail } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { resendVerificationEmail } from "@/app/app/actions";
import { cn } from "@/lib/cn";

export function Banner({ tone, text, cta, href }: { tone: "info" | "warning" | "danger"; text: string; cta?: string; href?: string }) {
  const Icon = tone === "info" ? Info : AlertTriangle;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm sm:px-6", tone === "info" ? "bg-brand-50 text-brand-700" : tone === "warning" ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>
      <Icon className="size-4 shrink-0" />
      <span className="flex-1">{text}</span>
      {cta && href && <Link href={href} className="font-semibold underline-offset-4 hover:underline">{cta}</Link>}
    </div>
  );
}

export function VerifyEmailBanner({ text, resend, resent }: { text: string; resend: string; resent: string }) {
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-3 bg-surface-muted px-4 py-2 text-sm text-muted sm:px-6">
      <Mail className="size-4 shrink-0" />
      <span className="flex-1">{text}</span>
      <button disabled={done || pending} onClick={() => start(async () => { const r = await resendVerificationEmail({}); if (r.ok) setDone(true); })} className="font-semibold text-brand disabled:opacity-70">
        {done ? resent : resend}
      </button>
    </div>
  );
}
