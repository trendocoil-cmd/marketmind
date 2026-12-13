import { z } from "zod";

/**
 * Server-side environment. Validated once, lazily, so a missing optional integration
 * (e.g. no video provider key yet) never crashes the app — the provider registry falls back to mocks.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().optional(),
  APP_URL: z.string().url().default("http://localhost:3000"),

  // 32-byte key, base64. Generate: openssl rand -base64 32
  ENCRYPTION_KEY: z.string().min(40),
  SESSION_SECRET: z.string().min(32),

  // Auth
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  // Meta / Instagram
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_GRAPH_VERSION: z.string().default("v23.0"),

  // AI providers (DB-configured keys take precedence over these)
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),

  // Storage (S3-compatible: Cloudflare R2 / AWS S3). Empty => local disk in dev.
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),

  // Payments
  PAYMENT_PROVIDER: z.enum(["mock", "cardcom", "tranzila", "payplus", "grow"]).default("mock"),
  PAYMENT_TERMINAL: z.string().optional(),
  PAYMENT_API_NAME: z.string().optional(),
  PAYMENT_API_PASSWORD: z.string().optional(),
  PAYMENT_WEBHOOK_SECRET: z.string().optional(),

  // Messaging
  EMAIL_PROVIDER: z.enum(["console", "resend"]).default("console"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("MarketMind AI <no-reply@marketmind.ai>"),
  WHATSAPP_PROVIDER: z.enum(["console", "meta"]).default("console"),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  • ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}\nSee .env.example`);
  }
  cached = parsed.data;
  return cached;
}
