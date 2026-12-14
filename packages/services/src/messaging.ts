import { AppError, brand, type EmailMessage, type EmailSender, type WhatsAppInbound, type WhatsAppMessage, type WhatsAppSender } from "@marketmind/core";
import { consoleEmail, consoleWhatsApp } from "@marketmind/core/providers/messaging/types";

/** Outbound channels. EMAIL_PROVIDER=console|resend, WHATSAPP_PROVIDER=console|meta. */

const resendEmail: EmailSender = {
  key: "resend",
  async send(msg: EmailMessage) {
    const key = process.env.RESEND_API_KEY;
    if (!key) throw new AppError("INTERNAL", "RESEND_API_KEY is not set");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM ?? `${brand.name} <no-reply@${brand.domain}>`, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, reply_to: msg.replyTo }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new AppError("INTERNAL", `Resend ${res.status}: ${(await res.text()).slice(0, 200)}`, { retryable: res.status >= 500 || res.status === 429 });
    return { id: ((await res.json()) as { id: string }).id };
  },
};

/** Template parameters may not contain newlines, tabs or 4+ consecutive spaces (Meta rejects the send). */
export function templateParam(text: string, max = 700): string {
  const flat = text.replace(/[\r\n\t]+/g, " · ").replace(/ {2,}/g, " ").replace(/^( · )+|( · )+$/g, "").trim();
  return (flat.length > max ? `${flat.slice(0, max - 1)}…` : flat) || "-";
}

/** Meta WhatsApp Cloud API. Business-initiated messages outside the 24h window require an approved template. */
const metaWhatsApp: WhatsAppSender = {
  key: "meta",
  async send(msg: WhatsAppMessage) {
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    if (!phoneId || !token) throw new AppError("INTERNAL", "WhatsApp Cloud API is not configured");
    const version = process.env.META_GRAPH_VERSION ?? "v23.0";
    const to = msg.to.replace(/[^\d]/g, "");
    let body: Record<string, unknown>;
    if (msg.template) {
      body = {
        messaging_product: "whatsapp", to, type: "template",
        template: {
          name: msg.template.name,
          language: { code: msg.template.language },
          components: [
            { type: "body", parameters: msg.template.variables.map((text) => ({ type: "text", text: templateParam(text) })) },
            ...(msg.template.buttonPayloads ?? []).map((payload, index) => ({ type: "button", sub_type: "quick_reply", index: String(index), parameters: [{ type: "payload", payload }] })),
          ],
        },
      };
    } else if (msg.buttons?.length) {
      body = {
        messaging_product: "whatsapp", to, type: "interactive",
        interactive: {
          type: "button",
          ...(msg.mediaUrl ? { header: { type: msg.mediaType ?? "image", [msg.mediaType ?? "image"]: { link: msg.mediaUrl } } } : {}),
          body: { text: msg.text.slice(0, 1024) },
          action: { buttons: msg.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) },
        },
      };
    } else {
      body = { messaging_product: "whatsapp", to, type: "text", text: { body: msg.text } };
    }
    const res = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new AppError("INTERNAL", `WhatsApp ${res.status}: ${(await res.text()).slice(0, 200)}`, { retryable: res.status >= 500 || res.status === 429 });
    const json = (await res.json()) as { messages?: { id: string }[] };
    return { id: json.messages?.[0]?.id ?? "" };
  },
  parseInbound(payload: unknown): WhatsAppInbound[] {
    const out: WhatsAppInbound[] = [];
    const entries = (payload as { entry?: { changes?: { value?: { messages?: Record<string, unknown>[] } }[] }[] }).entry ?? [];
    for (const e of entries) {
      for (const c of e.changes ?? []) {
        for (const m of c.value?.messages ?? []) {
          const interactive = m.interactive as { button_reply?: { id: string; title: string } } | undefined;
          const button = m.button as { payload?: string; text?: string } | undefined;
          out.push({
            from: String(m.from ?? ""),
            text: (m.text as { body?: string } | undefined)?.body ?? interactive?.button_reply?.title ?? button?.text,
            buttonId: interactive?.button_reply?.id ?? button?.payload,
            contextMessageId: (m.context as { id?: string } | undefined)?.id,
            timestamp: new Date(Number(m.timestamp ?? Date.now() / 1000) * 1000),
          });
        }
      }
    }
    return out;
  },
};

export function emailSender(): EmailSender {
  return process.env.EMAIL_PROVIDER === "resend" ? resendEmail : consoleEmail;
}

export function whatsAppSender(): WhatsAppSender {
  return process.env.WHATSAPP_PROVIDER === "meta" ? metaWhatsApp : consoleWhatsApp;
}

export function parseWhatsAppInbound(payload: unknown): WhatsAppInbound[] {
  return metaWhatsApp.parseInbound!(payload);
}

/** Minimal, mobile-friendly branded email layout (inline styles for email clients). */
export function emailLayout(opts: { title: string; body: string; ctaLabel?: string; ctaUrl?: string; dir?: "rtl" | "ltr" }): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return `<!doctype html><html dir="${opts.dir ?? "rtl"}"><body style="margin:0;background:#f4f2fb;font-family:Arial,Helvetica,sans-serif;color:#14112b">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="100%" style="max-width:560px;background:#fff;border-radius:16px;padding:32px" cellpadding="0" cellspacing="0">
<tr><td style="font-size:18px;font-weight:bold;color:${brand.colors.primary}">${esc(brand.name)}</td></tr>
<tr><td style="padding-top:20px;font-size:20px;font-weight:bold">${esc(opts.title)}</td></tr>
<tr><td style="padding-top:12px;font-size:15px;line-height:1.6;color:#4b4766;white-space:pre-line">${esc(opts.body)}</td></tr>
${opts.ctaUrl ? `<tr><td style="padding-top:24px"><a href="${esc(opts.ctaUrl)}" style="display:inline-block;background:${brand.colors.primary};color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:bold">${esc(opts.ctaLabel ?? "Open")}</a></td></tr>` : ""}
</table>
<p style="font-size:12px;color:#8a86a3;margin-top:16px">${esc(brand.name)} · ${esc(brand.domain)}</p>
</td></tr></table></body></html>`;
}
