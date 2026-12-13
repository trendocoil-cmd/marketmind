import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { getMessages } from "@/i18n/server";

export default async function AuthLayout({ children }: LayoutProps<"/">) {
  const t = await getMessages("auth");
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link href="/"><Logo /></Link>
          <LanguageSwitcher />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</div>
      </div>
      <aside className="relative hidden overflow-hidden bg-[linear-gradient(140deg,var(--brand),var(--brand-accent))] p-12 text-white lg:flex lg:flex-col lg:justify-end">
        <div className="bg-grid absolute inset-0 opacity-25" aria-hidden />
        <div className="absolute -end-24 -top-24 size-96 rounded-full bg-white/15 blur-3xl" aria-hidden />
        <div className="relative max-w-md">
          <h2 className="text-4xl font-bold leading-tight tracking-tight text-balance">{t.panelTitle}</h2>
          <ul className="mt-8 flex flex-col gap-4">
            {t.panelPoints.map((p) => (
              <li key={p} className="flex items-center gap-3 text-lg text-white/90"><CheckCircle2 className="size-5 shrink-0" />{p}</li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
