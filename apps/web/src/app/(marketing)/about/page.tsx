import { brand } from "@marketmind/core";
import { Eye, Lock, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { fmt } from "@/i18n/messages/define";
import { getDictionary, getLocale, getMessages } from "@/i18n/server";

export const metadata: Metadata = { title: "About" };

const ICONS = [Eye, Sparkles, Lock];

export default async function AboutPage() {
  const locale = await getLocale();
  const [t, dict] = await Promise.all([getMessages("legal", locale), getDictionary(locale)]);
  const a = t.about;
  return (
    <div className="relative overflow-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-grid opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      <section className="relative mx-auto max-w-3xl px-4 pb-12 pt-20 text-center sm:px-6 lg:pt-28">
        <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-6xl"><span className="text-gradient">{a.title}</span></h1>
        <p className="mt-6 text-lg leading-relaxed text-muted">{fmt(a.intro, { brand: brand.name })}</p>
      </section>
      <section className="mx-auto flex max-w-2xl flex-col gap-5 px-4 text-lg leading-relaxed sm:px-6">
        {a.body.map((p) => <p key={p}>{p}</p>)}
      </section>
      <section className="mx-auto grid max-w-5xl gap-4 px-4 py-20 sm:grid-cols-3 sm:px-6">
        {(a.values as unknown as [string, string][]).map(([title, desc], i) => {
          const Icon = ICONS[i] ?? Sparkles;
          return (
            <div key={title} className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
              <span className="grid size-11 place-items-center rounded-2xl bg-brand-50 text-brand"><Icon className="size-5" /></span>
              <h3 className="mt-4 text-lg font-semibold">{title}</h3>
              <p className="mt-1 text-muted">{desc}</p>
            </div>
          );
        })}
      </section>
      <div className="pb-24 text-center">
        <Link href="/signup" className={buttonVariants({ variant: "gradient", size: "lg" })}>{dict.common.getStarted}</Link>
      </div>
    </div>
  );
}
