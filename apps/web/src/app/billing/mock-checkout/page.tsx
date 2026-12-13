import { CreditCard, FlaskConical } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { getLocale, getMessages } from "@/i18n/server";
import { money } from "@/lib/format";
import { requireBusiness } from "@/lib/session";
import { simulatePayment } from "./actions";

export const metadata: Metadata = { title: "Test checkout", robots: { index: false } };

export default async function MockCheckoutPage({ searchParams }: PageProps<"/billing/mock-checkout">) {
  if (process.env.NODE_ENV === "production" || (process.env.PAYMENT_PROVIDER ?? "mock") !== "mock") notFound();
  await requireBusiness({ allowOnboarding: true });
  const sp = await searchParams;
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const locale = await getLocale();
  const t = (await getMessages("growth", locale)).mockCheckout;
  const amount = Number(get("amount")) || 0;
  const hidden = ["ref", "ext", "amount", "success", "cancel"] as const;

  return (
    <main className="grid min-h-dvh place-items-center bg-surface-muted p-4">
      <div className="w-full max-w-md rounded-3xl border border-border bg-surface p-8 shadow-lift">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          <FlaskConical className="size-3.5" /> {t.badge}
        </span>
        <h1 className="mt-4 flex items-center gap-2 text-2xl font-bold"><CreditCard className="size-6 text-brand" /> {t.title}</h1>
        <p className="mt-2 text-sm text-muted">{t.desc}</p>
        <div className="mt-6 flex items-center justify-between rounded-2xl bg-surface-muted px-4 py-3">
          <span className="text-sm text-muted">{t.amount}</span>
          <span className="text-xl font-bold">{money(amount, "ILS", locale)}</span>
        </div>
        <form action={simulatePayment} className="mt-6 flex flex-col gap-2">
          {hidden.map((k) => <input key={k} type="hidden" name={k} value={get(k)} />)}
          <Button type="submit" name="ok" value="1" variant="gradient" size="lg">{t.succeed}</Button>
          <Button type="submit" name="ok" value="0" variant="secondary">{t.fail}</Button>
        </form>
      </div>
    </main>
  );
}
