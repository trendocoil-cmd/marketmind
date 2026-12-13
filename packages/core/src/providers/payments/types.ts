/**
 * Payment provider contract, shaped around Israeli processors (Cardcom, Tranzila, PayPlus, Grow):
 *  - Card entry happens on the provider's hosted page / iframe → we never touch raw card data (PCI scope stays minimal).
 *  - The provider returns a reusable card TOKEN; recurring charges are done server-side by charging the token
 *    (our scheduler drives renewals, so plans/prices stay fully controlled from our Admin Panel).
 *  - The provider can issue the legal tax invoice / receipt (חשבונית מס קבלה).
 */

export interface Customer {
  businessId: string;
  name: string;
  email: string;
  phone?: string;
  taxId?: string; // ח.פ / ע.מ
}

export interface CheckoutRequest {
  customer: Customer;
  amount: number; // minor units (agorot)
  currency: "ILS" | "USD" | "EUR";
  description: string;
  /** Our internal reference (e.g. pending subscription / credit pack purchase id). */
  reference: string;
  successUrl: string;
  cancelUrl: string;
  webhookUrl: string;
  /** Ask the provider to save the card as a token for recurring charges. */
  saveCard: boolean;
  language: "he" | "en" | "ar";
}

export interface CheckoutSession {
  /** Hosted payment page / iframe URL to redirect the user to. */
  url: string;
  externalId: string;
}

export interface CardToken {
  token: string; // caller encrypts before storing
  last4?: string;
  brand?: string;
  expMonth?: number;
  expYear?: number;
}

export interface ChargeResult {
  success: boolean;
  externalId?: string;
  failureReason?: string;
  invoiceUrl?: string;
  invoiceNumber?: string;
}

/** Normalized webhook event. */
export type PaymentEvent =
  | { type: "checkout.succeeded"; reference: string; externalId: string; amount: number; card?: CardToken; invoiceUrl?: string; invoiceNumber?: string }
  | { type: "checkout.failed"; reference: string; externalId?: string; reason?: string }
  | { type: "ignored" };

export interface PaymentProvider {
  key: string;
  isConfigured(): boolean;
  createCheckout(req: CheckoutRequest): Promise<CheckoutSession>;
  /** Charge a saved token (recurring renewal, upgrade proration, credit pack). */
  chargeToken(args: { token: string; amount: number; currency: string; description: string; customer: Customer; reference: string }): Promise<ChargeResult>;
  /** Verify signature/authenticity and normalize the provider's callback. */
  parseWebhook(req: { headers: Record<string, string>; body: string; query: Record<string, string> }): Promise<PaymentEvent>;
  refund?(externalId: string, amount?: number): Promise<ChargeResult>;
}
