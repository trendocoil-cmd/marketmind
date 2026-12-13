"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Lightweight click-to-open popover (closes on outside click / Escape). */
export function Popover({ trigger, children, align = "end", className, label }: { trigger: (open: boolean) => ReactNode; children: (close: () => void) => ReactNode; align?: "start" | "end"; className?: string; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((v) => !v)} className="rounded-xl">
        {trigger(open)}
      </button>
      {open && (
        <div className={cn("absolute top-full z-50 mt-2 animate-fade-up rounded-2xl border border-border bg-surface p-1.5 shadow-lift [animation-duration:150ms]", align === "end" ? "end-0" : "start-0", className)}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
