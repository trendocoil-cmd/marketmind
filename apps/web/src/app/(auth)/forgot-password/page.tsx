import type { Metadata } from "next";
import Link from "next/link";
import { getMessages } from "@/i18n/server";
import { ForgotForm } from "../forms";

export const metadata: Metadata = { title: "Forgot password" };

export default async function ForgotPage() {
  const t = await getMessages("auth");
  return (
    <div className="flex animate-fade-up flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t.forgot.title}</h1>
        <p className="mt-1.5 text-muted">{t.forgot.subtitle}</p>
      </div>
      <ForgotForm t={t} />
      <Link href="/login" className="text-center text-sm font-semibold text-brand hover:underline">{t.forgot.back}</Link>
    </div>
  );
}
