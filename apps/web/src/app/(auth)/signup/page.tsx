import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getMessages } from "@/i18n/server";
import { getSession } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";
import { SignupForm } from "../forms";
import { GoogleButton } from "../google-button";

export const metadata: Metadata = { title: "Sign up" };

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null) ?? undefined;
  const plan = typeof sp.plan === "string" ? sp.plan.slice(0, 20) : undefined;
  const ref = typeof sp.ref === "string" ? sp.ref.slice(0, 20) : undefined;
  if (await getSession()) redirect(next ?? "/app");
  const t = await getMessages("auth");
  const [before, after] = t.signup.agree.split("{terms}");
  const [mid, end] = (after ?? "").split("{privacy}");
  return (
    <div className="flex animate-fade-up flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t.signup.title}</h1>
        <p className="mt-1.5 text-muted">{t.signup.subtitle}</p>
      </div>
      <GoogleButton label={t.google} orLabel={t.or} next={next ?? (plan ? `/onboarding?plan=${plan}` : undefined)} />
      <SignupForm t={t} next={next} plan={plan} refCode={ref} />
      <p className="text-center text-xs leading-relaxed text-muted">
        {before}<Link href="/terms" className="underline">{t.signup.terms}</Link>{mid}<Link href="/privacy" className="underline">{t.signup.privacy}</Link>{end}
      </p>
      <p className="text-center text-sm text-muted">
        {t.signup.hasAccount} <Link href="/login" className="font-semibold text-brand hover:underline">{t.signup.loginLink}</Link>
      </p>
    </div>
  );
}
