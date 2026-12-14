/**
 * Outbound messaging channels used by the Notification worker.
 * Email: console (dev) → Resend / SES. WhatsApp: console (dev) → Meta WhatsApp Cloud API.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export interface EmailSender {
  key: string;
  send(msg: EmailMessage): Promise<{ id: string }>;
}

export interface WhatsAppButton {
  id: string; // "approve" | "change" | "reject"
  title: string;
}

export interface WhatsAppMessage {
  to: string; // E.164
  text: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  buttons?: WhatsAppButton[];
  /** Approved template name — required by Meta for business-initiated messages outside the 24h window. */
  template?: {
    name: string;
    language: string;
    variables: string[];
    /** Per-send payloads of the template's quick-reply buttons, in button order. */
    buttonPayloads?: string[];
  };
}

/** Normalized inbound WhatsApp message (for the approval-by-WhatsApp flow). */
export interface WhatsAppInbound {
  from: string;
  text?: string;
  buttonId?: string;
  contextMessageId?: string;
  timestamp: Date;
}

export interface WhatsAppSender {
  key: string;
  send(msg: WhatsAppMessage): Promise<{ id: string }>;
  parseInbound?(body: unknown): WhatsAppInbound[];
}

export const consoleEmail: EmailSender = {
  key: "console",
  async send(msg) {
    console.log(`\n📧 [email:console] to=${msg.to} subject="${msg.subject}"\n${msg.text ?? msg.html.replace(/<[^>]+>/g, " ").slice(0, 500)}\n`);
    return { id: `console_${Date.now()}` };
  },
};

export const consoleWhatsApp: WhatsAppSender = {
  key: "console",
  async send(msg) {
    console.log(`\n💬 [whatsapp:console] to=${msg.to}${msg.template ? ` template=${msg.template.name}/${msg.template.language}` : ""}\n${msg.text}\n${msg.buttons?.map((b) => `[${b.title}]`).join(" ") ?? ""}\n`);
    return { id: `console_${Date.now()}` };
  },
};
