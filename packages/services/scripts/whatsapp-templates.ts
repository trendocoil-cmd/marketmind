/**
 * Registers the WhatsApp approval template (he/en/ar) with Meta and prints each one's review status.
 * Safe to re-run: existing templates are left as they are.
 *   npm run whatsapp:templates -w @marketmind/services
 * Needs WHATSAPP_BUSINESS_ACCOUNT_ID and WHATSAPP_ACCESS_TOKEN in .env. Never prints the token.
 */
import { APPROVAL_TEMPLATE } from "../src/whatsapp";

const waba = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
const token = process.env.WHATSAPP_ACCESS_TOKEN;
const version = process.env.META_GRAPH_VERSION ?? "v23.0";
if (!waba || !token) {
  console.error("Missing WHATSAPP_BUSINESS_ACCOUNT_ID or WHATSAPP_ACCESS_TOKEN in .env");
  process.exit(1);
}

const api = async (path: string, init: RequestInit = {}) => {
  const res = await fetch(`https://graph.facebook.com/${version}/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  return { ok: res.ok, body: (await res.json().catch(() => ({}))) as { error?: { message?: string; error_user_msg?: string }; data?: { name: string; language: string; status: string; rejected_reason?: string }[] } };
};

for (const lang of ["he", "ar", "en"] as const) {
  const { ok, body } = await api(`${waba}/message_templates`, {
    method: "POST",
    body: JSON.stringify({
      name: APPROVAL_TEMPLATE.name,
      language: lang,
      category: "UTILITY",
      components: [
        { type: "BODY", text: APPROVAL_TEMPLATE.body[lang], example: { body_text: [APPROVAL_TEMPLATE.example[lang]] } },
        { type: "BUTTONS", buttons: APPROVAL_TEMPLATE.buttons[lang].map((text) => ({ type: "QUICK_REPLY", text })) },
      ],
    }),
  });
  const msg = body.error?.error_user_msg ?? body.error?.message ?? "";
  console.log(`${lang}: ${ok ? "submitted for review" : /exist/i.test(msg) ? "already exists" : `failed: ${msg}`}`);
}

const { body } = await api(`${waba}/message_templates?name=${encodeURIComponent(APPROVAL_TEMPLATE.name)}&fields=name,language,status,rejected_reason`);
for (const t of body.data ?? []) console.log(`  ${t.name} [${t.language}] → ${t.status}${t.rejected_reason && t.rejected_reason !== "NONE" ? ` (${t.rejected_reason})` : ""}`);
