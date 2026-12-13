import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getLocale, getMessages } from "@/i18n/server";
import { requireBusiness } from "@/lib/session";
import { DangerForm } from "./danger";

export const metadata: Metadata = { title: "Privacy" };

export default async function PrivacySettingsPage() {
  const ctx = await requireBusiness();
  const t = (await getMessages("settings", await getLocale())).privacy;
  return (
    <>
      <section className="rounded-3xl border border-border bg-surface p-6 shadow-soft">
        <h2 className="text-lg font-semibold">{t.title}</h2>
        <p className="mt-1 text-sm text-muted">{t.subtitle} <Link href="/data-deletion" className="text-brand hover:underline">{t.policy}</Link></p>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface-muted/60 p-4">
          <div>
            <p className="font-medium">{t.instagram}</p>
            <p className="text-sm text-muted">{t.instagramDesc}</p>
          </div>
          <Link href="/app/social" className={buttonVariants({ variant: "secondary", size: "sm" })}>{t.manage}</Link>
        </div>
      </section>
      {ctx.permissions.includes("business.delete") && (
        <DangerForm kind="business" title={t.deleteBusiness} desc={t.deleteBusinessDesc} prompt={t.typeName.replace("{name}", ctx.business.name)} expected={ctx.business.name} button={t.deleteBtn} mismatch={t.confirmMismatch} />
      )}
      <DangerForm kind="account" title={t.deleteAccount} desc={t.deleteAccountDesc} prompt={t.typeDelete} expected="DELETE" button={t.deleteBtn} mismatch={t.confirmMismatch} />
    </>
  );
}
