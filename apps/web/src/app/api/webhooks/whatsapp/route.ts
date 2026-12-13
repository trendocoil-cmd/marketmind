import { createHmac, timingSafeEqual } from "node:crypto";
import { recordError } from "@marketmind/services/audit";
import { parseWhatsAppInbound } from "@marketmind/services/messaging";
import { rateLimit } from "@marketmind/services/rate-limit";
import { handleInbound } from "@marketmind/services/whatsapp";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/request";

/** Meta webhook verification handshake. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  if (expected && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === expected) {
    return new Response(q.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

function validSignature(body: string, header: string | null): boolean {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production"; // dev without Meta app: accept
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(body).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/** Inbound WhatsApp messages: approvals ("approve" buttons) and change requests by reply. */
export async function POST(request: Request) {
  try {
    await rateLimit("webhook", await clientIp());
    const body = await request.text();
    if (body.length > 512 * 1024) return NextResponse.json({ ok: false }, { status: 413 });
    if (!validSignature(body, request.headers.get("x-hub-signature-256"))) return NextResponse.json({ ok: false }, { status: 401 });
    const messages = parseWhatsAppInbound(JSON.parse(body));
    for (const m of messages) {
      try {
        await handleInbound(m);
      } catch (e) {
        await recordError("webhook:whatsapp.message", e);
      }
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    await recordError("webhook:whatsapp", e);
    // Always 200 to Meta for malformed payloads so it doesn't retry forever; errors are logged.
    return NextResponse.json({ ok: false });
  }
}
