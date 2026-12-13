"use client";

import { Languages } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LOCALES, LOCALE_LABELS } from "@/i18n/config";
import { setLocale } from "@/i18n/actions";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/cn";

export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, dict } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <label className={cn("relative inline-flex items-center gap-1.5 text-sm text-muted", className)}>
      <Languages className="size-4" aria-hidden />
      <span className="sr-only">{dict.common.language}</span>
      <select
        className="cursor-pointer appearance-none bg-transparent pe-1 font-medium text-foreground focus:outline-none disabled:opacity-50"
        value={locale}
        disabled={pending}
        onChange={(e) => start(async () => {
          await setLocale(e.target.value);
          router.refresh();
        })}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l}>{LOCALE_LABELS[l]}</option>
        ))}
      </select>
    </label>
  );
}
