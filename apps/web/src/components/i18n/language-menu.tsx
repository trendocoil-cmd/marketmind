"use client";

import { Check, Globe } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { setLocale } from "@/i18n/actions";
import { useI18n } from "@/i18n/client";
import { LOCALES, LOCALE_LABELS } from "@/i18n/config";
import { cn } from "@/lib/cn";

/** Icon-only language picker (globe) with a small popover menu. */
export function LanguageMenu({ className, plain = false }: { className?: string; plain?: boolean }) {
  const { locale, dict } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div ref={ref} className={cn("relative", className)}>
      <button
        type="button"
        aria-label={dict.common.language}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={pending}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "grid size-9 place-items-center rounded-xl text-foreground transition hover:bg-surface-muted disabled:opacity-50",
          !plain && "border border-border bg-surface shadow-soft",
        )}
      >
        <Globe className="size-5" strokeWidth={1.8} />
      </button>
      {open && (
        <ul role="menu" className="absolute end-0 top-full z-50 mt-2 min-w-36 overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-lift">
          {LOCALES.map((l) => (
            <li key={l} role="none">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={l === locale}
                onClick={() => {
                  setOpen(false);
                  if (l !== locale) start(async () => { await setLocale(l); router.refresh(); });
                }}
                className={cn("flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-surface-muted", l === locale && "font-semibold")}
              >
                {LOCALE_LABELS[l]}
                {l === locale && <Check className="size-4 text-brand" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
