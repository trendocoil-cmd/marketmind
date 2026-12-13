import { randomToken } from "../../crypto";
import { AppError } from "../../errors";
import type { PaymentProvider } from "./types";

const providers = new Map<string, PaymentProvider>();

export function registerPaymentProvider(p: PaymentProvider) {
  providers.set(p.key, p);
}

export function getPaymentProvider(key = process.env.PAYMENT_PROVIDER ?? "mock"): PaymentProvider {
  const p = providers.get(key);
  if (!p) throw new AppError("PAYMENT_FAILED", `Payment provider "${key}" is not registered`);
  if (!p.isConfigured()) throw new AppError("PAYMENT_FAILED", `Payment provider "${key}" is missing credentials`);
  return p;
}

/**
 * Mock provider: the hosted page is our own /billing/mock-checkout route which immediately
 * posts a success webhook. Lets the full subscribe → renew → invoice flow run in dev.
 */
export const mockPayments: PaymentProvider = {
  key: "mock",
  isConfigured: () => process.env.NODE_ENV !== "production",
  async createCheckout(req) {
    const externalId = `mock_chk_${randomToken(8)}`;
    const params = new URLSearchParams({ ref: req.reference, ext: externalId, amount: String(req.amount), success: req.successUrl, cancel: req.cancelUrl });
    return { url: `/billing/mock-checkout?${params}`, externalId };
  },
  async chargeToken() {
    return { success: true, externalId: `mock_charge_${randomToken(8)}` };
  },
  async parseWebhook({ body }) {
    const data = JSON.parse(body) as { reference: string; externalId: string; amount: number; ok: boolean };
    if (!data.ok) return { type: "checkout.failed", reference: data.reference, externalId: data.externalId };
    return {
      type: "checkout.succeeded",
      reference: data.reference,
      externalId: data.externalId,
      amount: data.amount,
      card: { token: `mock_tok_${randomToken(8)}`, last4: "4242", brand: "visa" },
    };
  },
};

registerPaymentProvider(mockPayments);
