import { getPaymentProvider } from "@marketmind/core/providers/payments/registry";
import { recordError } from "@marketmind/services/audit";
import { handlePaymentEvent } from "@marketmind/services/billing";
import { rateLimit } from "@marketmind/services/rate-limit";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/request";

/**
 * Payment provider callback. The provider adapter verifies authenticity (signature / server-to-server
 * lookup) in parseWebhook; handling is idempotent so retried deliveries are safe.
 */
export async function POST(request: Request) {
  try {
    await rateLimit("webhook", await clientIp());
    const body = await request.text();
    if (body.length > 256 * 1024) return NextResponse.json({ ok: false }, { status: 413 });
    const url = new URL(request.url);
    const event = await getPaymentProvider().parseWebhook({
      headers: Object.fromEntries(request.headers.entries()),
      body,
      query: Object.fromEntries(url.searchParams.entries()),
    });
    await handlePaymentEvent(event);
    return NextResponse.json({ ok: true });
  } catch (e) {
    await recordError("webhook:payments", e);
    // 400 tells the provider to retry later; details stay in our error log only.
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
