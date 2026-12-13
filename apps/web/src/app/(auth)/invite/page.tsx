import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@marketmind/db";
import { peekToken } from "@marketmind/services/auth";
import { buttonVariants } from "@/components/ui/button";
import { fmt } from "@/i18n/messages/define";
import { getDictionary, getMessages } from "@/i18n/server";
import { getSession } from "@/lib/session";
import { AcceptInvite } from "./accept";

export const metadata: Metadata = { title: "Invitation" };

export default async function InvitePage({ searchParams }: PageProps<"/invite">) {
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";
  const [t, dict] = [await getMessages("auth"), await getDictionary()];
  const invite = token ? await peekToken(token, "TEAM_INVITE").catch(() => null) : null;
  const business = invite?.businessId ? await prisma.business.findUnique({ where: { id: invite.businessId }, select: { name: true } }) : null;
  if (!invite || !business) {
    return <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-800">{t.invite.invalid}</p>;
  }
  const session = await getSession();
  const next = `/invite?token=${encodeURIComponent(token)}`;
  return (
    <div className="flex animate-fade-up flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t.invite.title}</h1>
        <p className="mt-1.5 text-muted">{fmt(t.invite.subtitle, { business: business.name, role: dict.role[invite.role ?? "VIEWER"] })}</p>
      </div>
      {session ? (
        <AcceptInvite token={token} label={t.invite.accept} />
      ) : (
        <>
          <p className="text-sm text-muted">{fmt(t.invite.loginFirst, { email: invite.email })}</p>
          <div className="flex gap-3">
            <Link href={`/login?next=${encodeURIComponent(next)}`} className={buttonVariants({ variant: "gradient", className: "flex-1" })}>{t.login.submit}</Link>
            <Link href={`/signup?next=${encodeURIComponent(next)}`} className={buttonVariants({ variant: "secondary", className: "flex-1" })}>{t.signup.submit}</Link>
          </div>
        </>
      )}
    </div>
  );
}
