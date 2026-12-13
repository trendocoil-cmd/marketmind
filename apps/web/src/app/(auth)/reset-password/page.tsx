import type { Metadata } from "next";
import Link from "next/link";
import { peekToken } from "@marketmind/services/auth";
import { getMessages } from "@/i18n/server";
import { ResetForm } from "../forms";

export const metadata: Metadata = { title: "Reset password" };

export default async function ResetPage({ searchParams }: PageProps<"/reset-password">) {
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";
  const t = await getMessages("auth");
  const valid = token ? Boolean(await peekToken(token, "PASSWORD_RESET")) : false;
  return (
    <div className="flex animate-fade-up flex-col gap-6">
      <h1 className="text-3xl font-bold tracking-tight">{t.reset.title}</h1>
      {valid ? <ResetForm t={t} token={token} /> : <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-800">{t.verify.fail}</p>}
      <Link href="/login" className="text-center text-sm font-semibold text-brand hover:underline">{t.forgot.back}</Link>
    </div>
  );
}
