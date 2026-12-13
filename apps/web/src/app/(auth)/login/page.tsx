import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getMessages } from "@/i18n/server";
import { getSession } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { LoginForm } from "../forms";
import { GoogleButton } from "../google-button";

export const metadata: Metadata = { title: "Login" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null) ?? undefined;
  if (await getSession()) redirect(next ?? "/app");
  const t = await getMessages("auth");
  const notice = sp.reset ? t.login.resetDone : sp.verified ? t.login.verified : sp.error === "google" ? undefined : undefined;
  return (
    <div className="flex animate-fade-up flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t.login.title}</h1>
        <p className="mt-1.5 text-muted">{t.login.subtitle}</p>
      </div>
      {sp.error === "google" && <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-800">{t.googleError}</p>}
      <GoogleButton label={t.google} orLabel={t.or} next={next} />
      <LoginForm t={t} next={next} notice={notice} />
      <p className="text-center text-sm text-muted">
        {t.login.noAccount} <Link href={`/signup${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-brand hover:underline">{t.login.signupLink}</Link>
      </p>
    </div>
  );
}
