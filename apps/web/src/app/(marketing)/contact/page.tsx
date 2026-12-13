import { brand } from "@marketmind/core";
import { Mail } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getMessages } from "@/i18n/server";
import { getMembership } from "@/lib/session";
import { ContactForm } from "./form";

export const metadata: Metadata = { title: "Contact" };

export default async function ContactPage() {
  const locale = await getLocale();
  const [t, m] = await Promise.all([getMessages("legal", locale), getMembership()]);
  return (
    <div className="mx-auto grid max-w-5xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.3fr]">
      <div>
        <h1 className="text-4xl font-bold tracking-tight">{t.contact.title}</h1>
        <p className="mt-4 text-lg text-muted">{t.contact.subtitle}</p>
        <p className="mt-8 text-sm text-muted">{t.contact.or}</p>
        <a href={`mailto:${brand.supportEmail}`} dir="ltr" className="mt-2 inline-flex items-center gap-2 font-medium text-brand"><Mail className="size-4" /> {brand.supportEmail}</a>
      </div>
      <ContactForm t={t.contact} d={{ name: m?.user.name ?? "", email: m?.user.email ?? "" }} />
    </div>
  );
}
