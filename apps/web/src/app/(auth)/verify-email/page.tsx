import { CheckCircle2, XCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { verifyEmail } from "@marketmind/services/auth";
import { buttonVariants } from "@/components/ui/button";
import { getMessages } from "@/i18n/server";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Verify email" };

export default async function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";
  const t = await getMessages("auth");
  const ok = token ? await verifyEmail(token).then(() => true, () => false) : false;
  const signedIn = Boolean(await getSession());
  return (
    <div className="flex animate-fade-up flex-col items-center gap-5 text-center">
      {ok ? <CheckCircle2 className="size-14 text-emerald-500" /> : <XCircle className="size-14 text-rose-500" />}
      <h1 className="text-2xl font-bold">{ok ? t.verify.ok : t.verify.fail}</h1>
      <Link href={signedIn ? "/app" : "/login?verified=1"} className={buttonVariants({ variant: "gradient", size: "lg" })}>{t.verify.continue}</Link>
    </div>
  );
}
