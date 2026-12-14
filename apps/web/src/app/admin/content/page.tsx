import { prisma } from "@marketmind/db";
import { PageHeader } from "@/components/ui/page";
import { getLocale, getMessages } from "@/i18n/server";
import { loc } from "@/lib/format";
import { deleteContentAction, saveFaqAction, saveTestimonialAction } from "../actions";
import { AForm } from "../admin-form";
import { Panel, input } from "../ui";

type L = { he?: string; en?: string; ar?: string };
const LANGS = ["he", "en", "ar"] as const;
const area = `${input} h-auto min-h-16 py-2`;

function I18nFields({ name, label, value, labels, multiline }: { name: string; label: string; value: L | null; labels: Record<(typeof LANGS)[number], string>; multiline?: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {LANGS.map((l) => (
        <label key={l} className="flex flex-col gap-1 text-xs text-muted">
          {label} · {labels[l]}
          {multiline ? <textarea name={`${name}.${l}`} defaultValue={value?.[l] ?? ""} dir={l === "en" ? "ltr" : "rtl"} className={area} /> : <input name={`${name}.${l}`} defaultValue={value?.[l] ?? ""} dir={l === "en" ? "ltr" : "rtl"} className={input} />}
        </label>
      ))}
    </div>
  );
}

export default async function AdminContent() {
  const locale = await getLocale();
  const t = await getMessages("admin", locale);
  const c = t.content;
  const [testimonials, faqs] = await Promise.all([prisma.testimonial.findMany({ orderBy: { sortOrder: "asc" } }), prisma.faqItem.findMany({ orderBy: { sortOrder: "asc" } })]);
  const langs = { he: c.he, en: c.en, ar: c.ar };

  const testimonialForm = (r?: (typeof testimonials)[number]) => (
    <AForm action={saveTestimonialAction} submit={r ? t.common.save : t.common.add} saved={t.common.saved} className="px-5 py-4">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">{c.businessName}<input name="businessName" defaultValue={r?.businessName} required className={input} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted">{c.ownerName}<input name="ownerName" defaultValue={r?.ownerName} required className={input} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted">{c.rating}<input name="rating" type="number" min={1} max={5} defaultValue={r?.rating ?? 5} className={`${input} w-16`} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted">{c.order}<input name="sortOrder" type="number" defaultValue={r?.sortOrder ?? 0} className={`${input} w-16`} /></label>
        <label className="inline-flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="isPublished" defaultChecked={r?.isPublished ?? false} /> {c.published}</label>
      </div>
      <I18nFields name="review" label={c.review} value={(r?.review as L) ?? null} labels={langs} multiline />
      <I18nFields name="result" label={c.result} value={(r?.result as L) ?? null} labels={langs} />
    </AForm>
  );
  const faqForm = (r?: (typeof faqs)[number]) => (
    <AForm action={saveFaqAction} submit={r ? t.common.save : t.common.add} saved={t.common.saved} className="px-5 py-4">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">{c.category}<input name="category" defaultValue={r?.category ?? "general"} className={input} dir="ltr" /></label>
        <label className="flex flex-col gap-1 text-xs text-muted">{c.order}<input name="sortOrder" type="number" defaultValue={r?.sortOrder ?? 0} className={`${input} w-16`} /></label>
        <label className="inline-flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="isPublished" defaultChecked={r?.isPublished ?? true} /> {c.published}</label>
      </div>
      <I18nFields name="question" label={c.question} value={(r?.question as L) ?? null} labels={langs} />
      <I18nFields name="answer" label={c.answer} value={(r?.answer as L) ?? null} labels={langs} multiline />
    </AForm>
  );
  const del = (kind: "testimonial" | "faq", id: string) => (
    <AForm action={deleteContentAction} inline submit={t.common.delete} variant="ghost" confirm={t.common.deleteConfirm} className="px-5 pb-3">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
    </AForm>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t.nav.content} />
      <Panel title={c.testimonials}>
        <div className="flex flex-col divide-y divide-border">
          {testimonials.map((r) => <div key={r.id}><p className="px-5 pt-4 text-sm font-medium">{r.businessName} — {loc(r.review, locale).slice(0, 80)}</p>{testimonialForm(r)}{del("testimonial", r.id)}</div>)}
          <div className="bg-surface-muted/40">{testimonialForm()}</div>
        </div>
      </Panel>
      <Panel title={c.faq}>
        <div className="flex flex-col divide-y divide-border">
          {faqs.map((r) => <div key={r.id}><p className="px-5 pt-4 text-sm font-medium">{loc(r.question, locale)}</p>{faqForm(r)}{del("faq", r.id)}</div>)}
          <div className="bg-surface-muted/40">{faqForm()}</div>
        </div>
      </Panel>
    </div>
  );
}
