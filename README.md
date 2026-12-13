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

## Getting started

1. `cp .env.example .env` and fill in `DATABASE_URL` (Neon), `REDIS_URL` (Upstash), and generate `ENCRYPTION_KEY` / `SESSION_SECRET` with `openssl rand -base64 32`.
2. `npm install`
3. `npm run db:generate && npm run db:push && npm run db:seed`
4. `npm run dev` (web, http://localhost:3000) and `npm run dev:worker` (background jobs)

## Renaming the product

Set `NEXT_PUBLIC_BRAND_*` variables (name, domain, colors, logo). No code changes needed.

## Build stages

1. ✅ Foundation — schema, provider layers, queues, security primitives, i18n/RTL, design system
2. Auth + onboarding wizard + Brand Brain + uploads
3. Landing page
4. AI layer + agents + first marketing plan
5. Content creation, versions, approvals, calendar
6. Workers, Instagram publishing, notifications
7. Payments, plans, credits, billing
8. Analytics, insights, monthly reports, admin panel
9. Hardening — rate limits, audit, tests, deployment
