# MarketMind AI

AI marketing department for small businesses: research → strategy → calendar → posts & Reels → owner approval → auto-publish to Instagram → analytics → learning.

## Monorepo

```
apps/
  web/        Next.js 16 (App Router) — landing, app, admin, API routes
  worker/     BullMQ workers + scheduler (AI, video, publishing, analytics, notifications, billing)
packages/
  db/         Prisma 7 schema + client (PostgreSQL)
  core/       Domain layer shared by web + worker:
              brand config · env · errors · crypto · logger · content state machine ·
              plans/credits · queue contracts · provider interfaces + registries
```

### Provider layers (all swappable)

| Layer | Interface | Dev default | Real adapters (planned) |
|---|---|---|---|
| AI text / image / video / voice / presenter | `core/providers/ai/types.ts` | mock | Claude, image + video vendors, TTS, avatar |
| Social | `core/providers/social/types.ts` | mock Instagram | Instagram Graph API → Facebook, TikTok, LinkedIn |
| Payments | `core/providers/payments/types.ts` | mock checkout | Cardcom / Tranzila / PayPlus / Grow |
| Storage | `core/providers/storage/types.ts` | local disk | Cloudflare R2 / S3 |
| Messaging | `core/providers/messaging/types.ts` | console | Resend (email), WhatsApp Cloud API |

AI providers are configured in the DB (`AIProvider`: enabled, priority, fallback, encrypted API key, cost) and managed from the Admin Panel.

## Getting started (local, no external accounts needed)

1. `cp .env.example .env`, then generate `ENCRYPTION_KEY` / `SESSION_SECRET` with `openssl rand -base64 32`.
2. Database: any PostgreSQL. For a zero-setup local DB run `npx prisma dev` (in `packages/db`) and put the printed URL in
   `DATABASE_URL`. That local server allows **one connection**, so also set `DATABASE_POOL_MAX=1`.
3. `npm install && npm run db:generate && npm run db:deploy && npm run db:seed`
   (`db:deploy` applies `packages/db/prisma/migrations`; after changing `schema.prisma` create a new migration with `npm run db:migrate`.)

### Supabase (hosted Postgres)

- `DATABASE_URL` = the **Transaction pooler** URI (port 6543) — used by the app.
- `DIRECT_URL` = the **Session pooler** URI (port 5432) — used only by migrations.
- TLS is verified against Supabase's root CA, which is bundled in `packages/db/src/supabase-ca.ts` (certificate checks are
  never switched off). Other hosts with a private CA can pass it as `DATABASE_CA_CERT` (PEM).
- The `lockdown` migration revokes all access of Supabase's `anon` / `authenticated` roles and enables RLS on every table;
  only the table owner the app connects as can read data. Keep the Supabase **Data API disabled** — the app doesn't use it.
4. `npm run dev` → http://localhost:3000

Without `REDIS_URL`, jobs run **inline** inside the web process and a small in-process scheduler handles cron work
(publishing, renewals, analytics). With `REDIS_URL`, run `npm run dev:worker` too (BullMQ). Set `INLINE_SCHEDULER=off`
to disable the in-process scheduler.

Without API keys every provider falls back to a **mock** (AI fixtures, branded placeholder images, a mock Instagram account,
a test checkout page at `/billing/mock-checkout`), so every flow can be clicked through end to end. Production never
serves mock output unless `DEMO_MODE=true`.

### Turning on the real providers

| What | How |
|---|---|
| Claude (text, strategy, captions) | `ANTHROPIC_API_KEY` in `.env`, or Admin → AI providers. Model `claude-opus-5-5`, with server-side refusal fallbacks enabled (`fallbacks: "default"`). For local experiments you can also sign in with `ant auth login`. |
| Images | `OPENAI_API_KEY` or Admin → AI providers |
| Video / voice / presenter | Admin → AI providers (Runway, Kling, Luma, ElevenLabs, HeyGen, Synthesia adapters are wired as placeholders until their API contracts are finalized) |
| Instagram | `META_APP_ID` + `META_APP_SECRET` (the mock account turns off automatically once they are set); redirect URI `<APP_URL>/api/social/instagram/callback` |
| WhatsApp approvals | `WHATSAPP_PROVIDER=meta`, phone number id, access token, `WHATSAPP_VERIFY_TOKEN`; webhook `<APP_URL>/api/webhooks/whatsapp` (signature checked with `META_APP_SECRET`) |
| Email | `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` |
| Payments | implement the `PaymentProvider` contract for Cardcom / Tranzila / PayPlus / Grow and set `PAYMENT_PROVIDER`; webhook `<APP_URL>/api/webhooks/payments` |
| Storage | `STORAGE_DRIVER=s3` + `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (works with Cloudflare R2) |

### Demo account & landing visuals

`npm run demo:data -w @marketmind/services` (dev only — refuses to run with `NODE_ENV=production`) creates a fully populated demo café
(`demo@marketmind.local`, prints a password and a session token): AI posts and Reels, approvals, published content with metrics,
a month of planned ideas and a follower/reach trend. The landing page draws the product in HTML/CSS
(`apps/web/src/components/landing/mocks.tsx`, texts in the `mock` block of `i18n/messages/landing.ts`) instead of shipping
screenshots: sharp at every size, nothing to download, and it follows theme changes.

### Super Admin

Sign up normally, set `SUPER_ADMIN_EMAIL` to that address and run `npm run db:seed` again. The panel is at `/admin`
(overview & MRR, businesses, users, profitability, plans/prices/trial/credit packs, AI providers, testimonials & FAQ,
support tickets, errors/jobs/audit log). `SUPPORT` staff can view and handle tickets/errors; everything touching money,
providers, roles or account state needs `SUPER_ADMIN`.

### Tests & checks

`npm run test -w @marketmind/services` (full content lifecycle against a real DB) · `npx tsc --noEmit -p apps/web` ·
`npx eslint src` in `apps/web`.

## Reels (AI video)

A Reel is several scenes stitched into one 15–60 s vertical video, not a single 8-second clip:

1. **Script** (Claude) is written for the requested length (picker on the Create page: 15 / 30 / 45 / 60 s).
2. **Voiceover** per scene (ElevenLabs). Each scene is stretched to fit its spoken line.
3. **Footage** per scene: the owner's videos, the owner's photos (slow push-in), AI clips (Higgsfield or Gemini Omni, image-to-video from the owner's photo) or an AI presenter (HeyGen).
4. **Composition** (`packages/services/src/content/compose.ts`): ffmpeg + sharp produce 1080×1920 / 30 fps H.264 with burned-in subtitles, headline, logo and loudness-normalised audio, plus a cover JPEG.

Jobs on the video queue: `reel.generate` → `reel.render` (polls every clip) → `reel.compose`.

- **Credits:** AI video credits are charged per AI-generated second and refunded if a clip fails. Owner footage is free.
- **Without keys:** scenes fall back to photos or brand cards, so the flow always completes.

**Providers.** Set the keys in `.env` or Admin → AI Providers (stored encrypted):

| Kind | Key | Notes |
|---|---|---|
| VIDEO | `gemini-omni` | `gemini-omni-1.2-flash`. Renders synchronously, so submit has a 6-minute timeout. First in the env fallback order (fastest and cheapest in testing). |
| VIDEO | `higgsfield` | Key `KEY_ID:KEY_SECRET`. Model = endpoint path. `config.modelsByPlan` = `{ "basic": "...", "growth": "...", "pro": "..." }`. `config.extraBody` holds extra request fields. Fallback when Gemini fails. |
| VOICE | `elevenlabs` | `config.voices` = `{ "default": "<id>", "he_male": "<id>" }` |
| PRESENTER | `heygen` | `config.avatarId` and `config.voices` = `{ "he": "<id>", "en": "<id>", "ar": "<id>" }` |

**Worker requirements:** `ffmpeg` (with libx264) and fonts for Hebrew/Arabic. On Debian/Ubuntu: `apt-get install -y ffmpeg fonts-noto-core fonts-noto-ui-core`. Set `FFMPEG_PATH` if ffmpeg is not on PATH.

## Renaming the product

Set `NEXT_PUBLIC_BRAND_*` variables (name, domain, colors, logo). No code changes needed.

## Build stages

1. ✅ Foundation — schema, provider layers, queues, security primitives, i18n/RTL, design system
2. ✅ Services engine — AI agents, content workflow & versions, approvals, publishing with retries, analytics & learning, billing, auth, notifications, jobs
3. ✅ Web app — landing, auth (email + Google), onboarding wizard, app shell, dashboard, AI team, calendar, create, posts/Reels, content detail & change requests, campaigns, assistant, notifications
4. ✅ Growth, settings, public & admin — analytics & monthly reports, media library, social accounts, billing & credits, webhooks, settings (Brand Brain, automation, team, account security, deletion), legal pages, help, contact, Super Admin panel

### Still placeholders

Real video/presenter vendor calls and server-side Reel composition (ffmpeg), Facebook/TikTok/LinkedIn publishing,
Israeli payment-processor adapters, presigned direct-to-bucket uploads for very large videos, and a lawyer's review of
the legal texts.
