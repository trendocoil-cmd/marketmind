import { AppError, brand, createLogger, type PaymentEvent } from "@marketmind/core";
import { decrypt, encrypt, randomToken } from "@marketmind/core/crypto";
import { getPaymentProvider } from "@marketmind/core/providers/payments/registry";
import { prisma, type BillingInterval, type Plan, type Subscription } from "@marketmind/db";
import { audit } from "./audit";
import { getTrialSettings, grantCredits, grantPlanCredits } from "./entitlements";
import { dispatch } from "./jobs/dispatch";
import { notify } from "./notifications";

/**
 * Billing: monthly / annual subscriptions, free trial, upgrade (immediate, prorated), downgrade (at renewal),
 * cancel (at period end), renewals driven by our scheduler (charging the provider's saved card token),
 * invoices and extra credit packs. Card data never touches our servers (hosted payment page).
 */
const log = createLogger("billing");

function addInterval(d: Date, interval: BillingInterval): Date {
  const n = new Date(d);
  if (interval === "YEAR") n.setUTCFullYear(n.getUTCFullYear() + 1);
  else n.setUTCMonth(n.getUTCMonth() + 1);
  return n;
}

function priceOf(plan: Plan, interval: BillingInterval) {
  return interval === "YEAR" ? (plan.yearlyPrice ?? plan.monthlyPrice * 10) : plan.monthlyPrice;
}

async function nextInvoiceNumber() {
  const ym = new Date().toISOString().slice(0, 7).replace("-", "");
  const count = await prisma.invoice.count({ where: { number: { startsWith: `INV-${ym}` } } });
  return `INV-${ym}-${String(count + 1).padStart(5, "0")}`;
}

function withStatus(path: string, status: string) {
  const safe = path.startsWith("/") && !path.startsWith("//") ? path : "/app/billing";
  return `${brand.appUrl}${safe}${safe.includes("?") ? "&" : "?"}status=${status}`;
}

export async function publicPlans() {
  return prisma.plan.findMany({ where: { isActive: true, isPublic: true }, orderBy: { sortOrder: "asc" }, include: { limits: true } });
}

async function customerOf(businessId: string) {
  const b = await prisma.business.findUniqueOrThrow({ where: { id: businessId }, include: { members: { where: { role: "OWNER" }, include: { user: true } } } });
  const owner = b.members[0]?.user;
  return { business: b, customer: { businessId, name: b.name, email: owner?.email ?? "", phone: b.phone ?? owner?.phone ?? undefined }, locale: owner?.locale ?? "he" };
}

/** Free trial without a card (admin-configurable). Returns null if trials are disabled or already used. */
export async function startTrial(businessId: string, planKey: string, userId: string) {
  const t = await getTrialSettings();
  if (t.mode !== "days" || t.days <= 0 || t.requireCard) return null;
  const used = await prisma.subscription.count({ where: { businessId } });
  if (used > 0) return null;
  const plan = await prisma.plan.findUniqueOrThrow({ where: { key: planKey } });
  const now = new Date();
  const end = new Date(now.getTime() + t.days * 86400_000);
  const sub = await prisma.subscription.create({
    data: { businessId, planId: plan.id, status: "TRIALING", interval: "MONTH", priceAmount: plan.monthlyPrice, currency: plan.currency, paymentProvider: process.env.PAYMENT_PROVIDER ?? "mock", currentPeriodStart: now, currentPeriodEnd: end, trialEndsAt: end },
  });
  // Trial credits: a slice of the plan grant so owners can feel the product.
  await grantCredits(businessId, "GENERATION", Math.min(60, plan.generationCredits), "TRIAL", "Free trial");
  await grantCredits(businessId, "IMAGE", Math.min(5, plan.imageCredits), "TRIAL", "Free trial");
  await grantCredits(businessId, "VIDEO", Math.min(20, plan.videoCredits), "TRIAL", "Free trial");
  await audit({ action: "subscription.trial_started", actorId: userId, businessId, targetType: "Subscription", targetId: sub.id, metadata: { plan: plan.key, days: t.days } });
  return sub;
}

/** Hosted checkout for a new subscription (or to convert a trial / change card). */
export async function startCheckout(businessId: string, userId: string, planKey: string, interval: BillingInterval = "MONTH", opts: { returnPath?: string } = {}) {
  const plan = await prisma.plan.findUnique({ where: { key: planKey } });
  if (!plan || !plan.isActive) throw new AppError("NOT_FOUND", "Plan not found");
  const { customer, locale } = await customerOf(businessId);
  const amount = priceOf(plan, interval);
  const now = new Date();
  const pending = await prisma.subscription.create({
    data: { businessId, planId: plan.id, status: "INCOMPLETE", interval, priceAmount: amount, currency: plan.currency, paymentProvider: process.env.PAYMENT_PROVIDER ?? "mock", currentPeriodStart: now, currentPeriodEnd: addInterval(now, interval) },
  });
  const provider = getPaymentProvider();
  const session = await provider.createCheckout({
    customer, amount, currency: plan.currency as "ILS", description: `${brand.name} ${plan.name} (${interval === "YEAR" ? "annual" : "monthly"})`,
    reference: `sub:${pending.id}`, successUrl: withStatus(opts.returnPath ?? "/app/billing", "success"), cancelUrl: withStatus(opts.returnPath ?? "/app/billing", "canceled"),
    webhookUrl: `${brand.appUrl}/api/webhooks/payments`, saveCard: true, language: locale,
  });
  await prisma.subscription.update({ where: { id: pending.id }, data: { externalId: session.externalId } });
  await audit({ action: "billing.checkout_started", actorId: userId, businessId, targetType: "Subscription", targetId: pending.id, metadata: { plan: plan.key, interval } });
  return session.url;
}

export async function buyCreditPack(businessId: string, userId: string, packKey: string) {
  const pack = await prisma.creditPack.findUnique({ where: { key: packKey } });
  if (!pack || !pack.isActive) throw new AppError("NOT_FOUND", "Credit pack not found");
  const { customer, locale } = await customerOf(businessId);
  const reference = `pack:${pack.id}:${businessId}:${randomToken(6)}`;
  const sub = await prisma.subscription.findFirst({ where: { businessId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] }, paymentMethodToken: { not: null } }, orderBy: { createdAt: "desc" } });
  const provider = getPaymentProvider();
  const description = `${brand.name}: ${(pack.name as Record<string, string>)[locale] ?? pack.key}`;
  if (sub?.paymentMethodToken) {
    const res = await provider.chargeToken({ token: decrypt(sub.paymentMethodToken), amount: pack.price, currency: pack.currency, description, customer, reference });
    if (!res.success) throw new AppError("PAYMENT_FAILED", res.failureReason ?? "Charge declined");
    await handlePaymentEvent({ type: "checkout.succeeded", reference, externalId: res.externalId ?? reference, amount: pack.price, invoiceUrl: res.invoiceUrl, invoiceNumber: res.invoiceNumber });
    await audit({ action: "billing.credits_purchased", actorId: userId, businessId, targetType: "CreditPack", targetId: pack.id });
    return null;
  }
  const session = await provider.createCheckout({
    customer, amount: pack.price, currency: pack.currency as "ILS", description, reference, successUrl: `${brand.appUrl}/app/billing?status=success`, cancelUrl: `${brand.appUrl}/app/billing`,
    webhookUrl: `${brand.appUrl}/api/webhooks/payments`, saveCard: false, language: locale,
  });
  return session.url;
}

/** Idempotent webhook handling (provider may deliver the same event more than once). */
export async function handlePaymentEvent(event: PaymentEvent) {
  if (event.type === "ignored") return;
  const [kind, id, businessIdFromRef] = event.reference.split(":");

  if (event.type === "checkout.failed") {
    if (kind === "sub" && id) await prisma.subscription.updateMany({ where: { id, status: "INCOMPLETE" }, data: { status: "EXPIRED" } });
    return;
  }

  // Idempotency: a payment with this provider id was already recorded.
  const provider = process.env.PAYMENT_PROVIDER ?? "mock";
  const dup = await prisma.payment.findUnique({ where: { provider_externalId: { provider, externalId: event.externalId } } });
  if (dup) return;

  if (kind === "sub" && id) {
    const sub = await prisma.subscription.findUnique({ where: { id }, include: { plan: true } });
    if (!sub) throw new AppError("NOT_FOUND", "Subscription for payment not found");
    const now = new Date();
    // Replace any other live subscription (plan change via checkout / trial conversion).
    const previous = await prisma.subscription.findMany({ where: { businessId: sub.businessId, id: { not: sub.id }, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } } });
    for (const p of previous) await prisma.subscription.update({ where: { id: p.id }, data: { status: "CANCELED", canceledAt: now } });
    await prisma.subscription.update({
      where: { id: sub.id },
      data: {
        status: "ACTIVE", currentPeriodStart: now, currentPeriodEnd: addInterval(now, sub.interval), failedPaymentCount: 0,
        paymentMethodToken: event.card ? encrypt(event.card.token) : sub.paymentMethodToken, paymentMethodLast4: event.card?.last4 ?? sub.paymentMethodLast4, paymentMethodBrand: event.card?.brand ?? sub.paymentMethodBrand,
      },
    });
    const invoice = await prisma.invoice.create({
      data: {
        businessId: sub.businessId, subscriptionId: sub.id, number: event.invoiceNumber ?? (await nextInvoiceNumber()), status: "PAID", amount: event.amount, currency: sub.currency,
        description: `${sub.plan.name} — ${sub.interval === "YEAR" ? "annual" : "monthly"}`, documentUrl: event.invoiceUrl, periodStart: now, periodEnd: addInterval(now, sub.interval), paidAt: now,
        lineItems: [{ description: sub.plan.name, amount: event.amount }],
      },
    });
    await prisma.payment.create({ data: { businessId: sub.businessId, invoiceId: invoice.id, provider, externalId: event.externalId, amount: event.amount, currency: sub.currency, status: "SUCCEEDED" } });
    await grantPlanCredits(sub.businessId, sub.plan);
    await audit({ action: "subscription.activated", businessId: sub.businessId, targetType: "Subscription", targetId: sub.id, metadata: { plan: sub.plan.key, amount: event.amount } });
    return;
  }

  if (kind === "pack" && id && businessIdFromRef) {
    const pack = await prisma.creditPack.findUniqueOrThrow({ where: { id } });
    const invoice = await prisma.invoice.create({
      data: { businessId: businessIdFromRef, number: event.invoiceNumber ?? (await nextInvoiceNumber()), status: "PAID", amount: event.amount, currency: pack.currency, description: `Credit pack ${pack.key}`, documentUrl: event.invoiceUrl, paidAt: new Date(), lineItems: [{ description: pack.key, amount: event.amount }] },
    });
    await prisma.payment.create({ data: { businessId: businessIdFromRef, invoiceId: invoice.id, provider, externalId: event.externalId, amount: event.amount, currency: pack.currency, status: "SUCCEEDED" } });
    await grantCredits(businessIdFromRef, pack.type, pack.amount, "PURCHASE", pack.key, { refType: "invoice", refId: invoice.id });
  }
}

/** Upgrade now (charge the prorated difference to the saved card) or schedule a downgrade for renewal. */
export async function changePlan(businessId: string, userId: string, planKey: string): Promise<{ checkoutUrl?: string; scheduled?: boolean }> {
  const target = await prisma.plan.findUnique({ where: { key: planKey } });
  if (!target || !target.isActive) throw new AppError("NOT_FOUND", "Plan not found");
  const sub = await prisma.subscription.findFirst({ where: { businessId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } }, include: { plan: true }, orderBy: { createdAt: "desc" } });
  if (!sub || sub.status === "TRIALING" || !sub.paymentMethodToken) return { checkoutUrl: await startCheckout(businessId, userId, planKey, sub?.interval ?? "MONTH") };
  if (sub.planId === target.id) return {};
  const newPrice = priceOf(target, sub.interval);
  if (newPrice < sub.priceAmount) {
    await prisma.subscription.update({ where: { id: sub.id }, data: { pendingPlanId: target.id } });
    await audit({ action: "subscription.downgrade_scheduled", actorId: userId, businessId, targetType: "Subscription", targetId: sub.id, metadata: { from: sub.plan.key, to: target.key } });
    return { scheduled: true };
  }
  const remaining = Math.max(0, sub.currentPeriodEnd.getTime() - Date.now()) / Math.max(1, sub.currentPeriodEnd.getTime() - sub.currentPeriodStart.getTime());
  const prorated = Math.round((newPrice - sub.priceAmount) * remaining);
  const { customer } = await customerOf(businessId);
  if (prorated > 0) {
    const res = await getPaymentProvider().chargeToken({ token: decrypt(sub.paymentMethodToken), amount: prorated, currency: sub.currency, description: `${brand.name} upgrade to ${target.name}`, customer, reference: `upgrade:${sub.id}` });
    if (!res.success) throw new AppError("PAYMENT_FAILED", res.failureReason ?? "Charge declined");
    const invoice = await prisma.invoice.create({
      data: { businessId, subscriptionId: sub.id, number: res.invoiceNumber ?? (await nextInvoiceNumber()), status: "PAID", amount: prorated, currency: sub.currency, description: `Upgrade ${sub.plan.name} → ${target.name} (prorated)`, documentUrl: res.invoiceUrl, paidAt: new Date() },
    });
    await prisma.payment.create({ data: { businessId, invoiceId: invoice.id, provider: sub.paymentProvider, externalId: res.externalId ?? `upgrade_${invoice.id}`, amount: prorated, currency: sub.currency, status: "SUCCEEDED" } });
  }
  await prisma.subscription.update({ where: { id: sub.id }, data: { planId: target.id, priceAmount: newPrice, pendingPlanId: null } });
  await grantPlanCredits(businessId, target);
  await audit({ action: "subscription.upgraded", actorId: userId, businessId, targetType: "Subscription", targetId: sub.id, metadata: { from: sub.plan.key, to: target.key, prorated } });
  return {};
}

export async function cancelSubscription(businessId: string, userId: string, reason?: string) {
  const sub = await prisma.subscription.findFirst({ where: { businessId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } }, orderBy: { createdAt: "desc" } });
  if (!sub) throw new AppError("NOT_FOUND", "No active subscription");
  await prisma.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true, canceledAt: new Date() } });
  await audit({ action: "subscription.canceled", actorId: userId, businessId, targetType: "Subscription", targetId: sub.id, metadata: { reason: reason ?? null } });
}

export async function resumeSubscription(businessId: string, userId: string) {
  const sub = await prisma.subscription.findFirst({ where: { businessId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] }, cancelAtPeriodEnd: true }, orderBy: { createdAt: "desc" } });
  if (!sub) return;
  await prisma.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: false, canceledAt: null } });
  await audit({ action: "subscription.resumed", actorId: userId, businessId, targetType: "Subscription", targetId: sub.id });
}

/** Hourly cron. */
export async function processRenewals(now = new Date()) {
  // 1. Ends of period with cancel requested / trials without card → expire.
  const ending = await prisma.subscription.findMany({ where: { status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] }, currentPeriodEnd: { lte: now } }, take: 500 });
  let renewals = 0;
  for (const sub of ending) {
    if (sub.cancelAtPeriodEnd || (sub.status === "TRIALING" && !sub.paymentMethodToken)) {
      await prisma.subscription.update({ where: { id: sub.id }, data: { status: sub.cancelAtPeriodEnd ? "CANCELED" : "EXPIRED" } });
      await audit({ action: "subscription.ended", businessId: sub.businessId, targetType: "Subscription", targetId: sub.id });
      continue;
    }
    await dispatch("billing.renew", { subscriptionId: sub.id }, { jobId: `renew:${sub.id}:${sub.currentPeriodEnd.toISOString().slice(0, 10)}` });
    renewals++;
  }
  // 2. Heads-up 3 days before renewal (once per period).
  const soon = await prisma.subscription.findMany({ where: { status: "ACTIVE", cancelAtPeriodEnd: false, currentPeriodEnd: { gt: now, lte: new Date(now.getTime() + 3 * 86400_000) } }, take: 500 });
  for (const sub of soon) {
    const already = await prisma.notification.findFirst({ where: { businessId: sub.businessId, type: "SUBSCRIPTION_EXPIRING", createdAt: { gte: new Date(now.getTime() - 5 * 86400_000) } } });
    if (!already) await notify({ businessId: sub.businessId, type: "SUBSCRIPTION_EXPIRING", audience: "owners", link: "/app/billing", vars: { when: sub.currentPeriodEnd.toISOString().slice(0, 10) } });
  }
  return { ending: ending.length, renewals };
}

export async function renewSubscription(subscriptionId: string) {
  const sub = await prisma.subscription.findUnique({ where: { id: subscriptionId }, include: { plan: true } });
  if (!sub || !["ACTIVE", "TRIALING", "PAST_DUE"].includes(sub.status) || sub.currentPeriodEnd > new Date()) return { skipped: true };
  if (!sub.paymentMethodToken) throw new AppError("PAYMENT_FAILED", "No saved payment method", { retryable: false });
  const plan: Plan = sub.pendingPlanId ? await prisma.plan.findUniqueOrThrow({ where: { id: sub.pendingPlanId } }) : sub.plan;
  const amount = priceOf(plan, sub.interval);
  const { customer } = await customerOf(sub.businessId);
  const res = await getPaymentProvider().chargeToken({ token: decrypt(sub.paymentMethodToken), amount, currency: sub.currency, description: `${brand.name} ${plan.name}`, customer, reference: `renew:${sub.id}:${sub.currentPeriodEnd.toISOString().slice(0, 10)}` });
  if (!res.success) {
    await onRenewalFailed(sub, res.failureReason ?? "declined");
    return { success: false };
  }
  const start = sub.currentPeriodEnd;
  const end = addInterval(start, sub.interval);
  await prisma.subscription.update({ where: { id: sub.id }, data: { status: "ACTIVE", planId: plan.id, priceAmount: amount, pendingPlanId: null, currentPeriodStart: start, currentPeriodEnd: end, failedPaymentCount: 0, trialEndsAt: null } });
  const invoice = await prisma.invoice.create({
    data: { businessId: sub.businessId, subscriptionId: sub.id, number: res.invoiceNumber ?? (await nextInvoiceNumber()), status: "PAID", amount, currency: sub.currency, description: `${plan.name} renewal`, documentUrl: res.invoiceUrl, periodStart: start, periodEnd: end, paidAt: new Date() },
  });
  await prisma.payment.create({ data: { businessId: sub.businessId, invoiceId: invoice.id, provider: sub.paymentProvider, externalId: res.externalId ?? `renew_${invoice.id}`, amount, currency: sub.currency, status: "SUCCEEDED" } });
  await grantPlanCredits(sub.businessId, plan);
  log.info("renewed", { subscriptionId: sub.id, plan: plan.key });
  return { success: true };
}

async function onRenewalFailed(sub: Subscription, reason: string) {
  const fails = sub.failedPaymentCount + 1;
  await prisma.subscription.update({ where: { id: sub.id }, data: { status: fails >= 3 ? "EXPIRED" : "PAST_DUE", failedPaymentCount: fails } });
  await prisma.payment.create({ data: { businessId: sub.businessId, provider: sub.paymentProvider, externalId: `failed_${sub.id}_${Date.now()}`, amount: sub.priceAmount, currency: sub.currency, status: "FAILED", failureReason: reason.slice(0, 300) } });
  await notify({ businessId: sub.businessId, type: "PAYMENT_FAILED", audience: "owners", link: "/app/billing" });
  await audit({ action: "subscription.payment_failed", businessId: sub.businessId, targetType: "Subscription", targetId: sub.id, metadata: { attempt: fails, reason } });
}

/** Admin: change a subscription directly (comp, plan change, extend). */
export async function adminSetSubscription(adminId: string, businessId: string, planKey: string, months: number) {
  const plan = await prisma.plan.findUniqueOrThrow({ where: { key: planKey } });
  const now = new Date();
  await prisma.subscription.updateMany({ where: { businessId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } }, data: { status: "CANCELED", canceledAt: now } });
  const end = new Date(now);
  end.setUTCMonth(end.getUTCMonth() + Math.max(1, months));
  const sub = await prisma.subscription.create({ data: { businessId, planId: plan.id, status: "ACTIVE", interval: "MONTH", priceAmount: 0, currency: plan.currency, paymentProvider: "admin", currentPeriodStart: now, currentPeriodEnd: end } });
  await grantPlanCredits(businessId, plan);
  await audit({ action: "admin.subscription_changed", actorId: adminId, businessId, targetType: "Subscription", targetId: sub.id, metadata: { plan: planKey, months } });
  return sub;
}
