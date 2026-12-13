import { brand } from "@marketmind/core";
import type { Metadata } from "next";
import { fmt } from "@/i18n/messages/define";
import { getLocale, getMessages } from "@/i18n/server";
import { dateOnly } from "@/lib/format";

export type DocKey = "privacy" | "terms" | "cookies" | "dataDeletion";

/** Bump when the legal texts change. */
const UPDATED = "2026-12-01";

export async function legalMetadata(key: DocKey): Promise<Metadata> {
  const t = await getMessages("legal");
  return { title: t.docs[key].title, alternates: { languages: {} } };
}

export async function LegalDoc({ docKey }: { docKey: DocKey }) {
  const locale = await getLocale();
  const t = await getMessages("legal", locale);
  const doc = t.docs[docKey];
  const fill = (s: string) => fmt(s, { brand: brand.name, email: brand.supportEmail });
  const sections = doc.sections as unknown as [string, string][];
  return (
    <article className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:py-24">
      <header className="max-w-3xl">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{doc.title}</h1>
        <p className="mt-3 text-sm text-muted">{fmt(t.updated, { date: dateOnly(`${UPDATED}T12:00:00Z`, locale) })}</p>
        <p className="mt-6 text-lg leading-relaxed text-muted">{fill(doc.intro)}</p>
      </header>
      <div className="mt-12 grid gap-12 lg:grid-cols-[14rem_1fr]">
        <nav aria-label={t.toc} className="hidden lg:block">
          <div className="sticky top-24">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">{t.toc}</p>
            <ol className="flex flex-col gap-2 text-sm">
              {sections.map(([h], i) => <li key={h}><a href={`#s${i + 1}`} className="text-muted hover:text-foreground">{h}</a></li>)}
            </ol>
          </div>
        </nav>
        <div className="flex max-w-3xl flex-col gap-10">
          {sections.map(([h, body], i) => (
            <section key={h} id={`s${i + 1}`} className="scroll-mt-24">
              <h2 className="text-xl font-semibold">{i + 1}. {h}</h2>
              <p className="mt-3 leading-relaxed text-muted">{fill(body)}</p>
            </section>
          ))}
        </div>
      </div>
    </article>
  );
}
