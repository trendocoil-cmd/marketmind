import { ChevronDown, LifeBuoy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getLocale, getMessages } from "@/i18n/server";
import { faqItems } from "@/lib/public-data";

export const metadata: Metadata = { title: "Help" };

export default async function HelpPage() {
  const locale = await getLocale();
  const [t, faq] = await Promise.all([getMessages("legal", locale), faqItems(locale)]);
  return (
    <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
      <header className="text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand"><LifeBuoy className="size-7" /></span>
        <h1 className="mt-5 text-4xl font-bold tracking-tight">{t.help.title}</h1>
        <p className="mt-3 text-muted">{t.help.subtitle}</p>
      </header>
      <div className="mt-12 flex flex-col gap-3">
        {faq.length === 0 && <p className="text-center text-muted">{t.help.empty}</p>}
        {faq.map((f) => (
          <details key={f.id} className="group rounded-2xl border border-border bg-surface px-5 shadow-soft open:shadow-lift">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
              {f.q}
              <ChevronDown className="size-5 shrink-0 text-muted transition group-open:rotate-180" />
            </summary>
            <p className="whitespace-pre-line pb-5 leading-relaxed text-muted">{f.a}</p>
          </details>
        ))}
      </div>
      <div className="mt-12 text-center">
        <Link href="/contact" className={buttonVariants({ variant: "secondary", size: "lg" })}>{t.help.contactCta}</Link>
      </div>
    </div>
  );
}
