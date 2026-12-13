"use server";

import { AppError, brand } from "@marketmind/core";
import { getPaymentProvider } from "@marketmind/core/providers/payments/registry";
import { prisma } from "@marketmind/db";
import { handlePaymentEvent } from "@marketmind/services/billing";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { run } from "@/lib/action";
import { businessCtx } from "@/lib/session";

/** Only same-app return URLs (absolute app URL or relative path) — never an open redirect. */
function safeReturn(url: string): string {
  if (url.startsWith(brand.appUrl + "/")) url = url.slice(brand.appUrl.length);
  return url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\") ? url : "/app/billing";
}

const Input = z.object({
  ref: z.string().min(3).max(200),
  ext: z.string().regex(/^mock_chk_[A-Za-z0-9_-]+$/),
  amount: z.coerce.number().int().min(0).max(100_000_000),
  success: z.string().max(1000),
  cancel: z.string().max(1000),
  ok: z.enum(["1", "0"]),
});

/**
 * Development-only stand-in for a hosted payment page: simulates the provider callback.
 * Refuses to run unless the mock provider is active and we're not in production.
 */
export async function simulatePayment(fd: FormData) {
  const d = Input.parse(Object.fromEntries(fd.entries()));
  const res = await run(async () => {
    if (process.env.NODE_ENV === "production" || (process.env.PAYMENT_PROVIDER ?? "mock") !== "mock") throw new AppError("FORBIDDEN", "Mock checkout disabled");
    const ctx = await businessCtx("billing.manage");
    const [kind, refId, refBusiness] = d.ref.split(":");
    let own = kind === "pack" && refBusiness === ctx.business.id;
    if (kind === "sub" && refId) own = (await prisma.subscription.findUnique({ where: { id: refId }, select: { businessId: true } }))?.businessId === ctx.business.id;
    if (!own) throw new AppError("FORBIDDEN", "Reference does not belong to this business");
    const event = await getPaymentProvider("mock").parseWebhook({
      headers: {},
      query: {},
      body: JSON.stringify({ reference: d.ref, externalId: d.ext, amount: d.amount, ok: d.ok === "1" }),
    });
    await handlePaymentEvent(event);
  });
  revalidatePath("/app", "layout");
  redirect(safeReturn(res.ok && d.ok === "1" ? d.success : d.cancel));
}
