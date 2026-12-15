import type { NextConfig } from "next";
import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";

// Single .env at the monorepo root, shared by web + worker + db.
loadEnv({ path: resolve(import.meta.dirname, "../../.env") });

const isDev = process.env.NODE_ENV !== "production";

// Content-Security-Policy: only our own scripts/styles/fonts run. Next.js still needs inline
// scripts for hydration (no nonce setup), and dev mode needs eval + the HMR websocket.
// Images/media may come from https (Instagram CDN, R2). Forms may post/redirect to https
// (Stripe checkout, Meta OAuth). Nothing may frame us.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https:",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  // The product is almost entirely per-user/dynamic; we opt into caching explicitly where it helps.
  cacheComponents: false,
  poweredByHeader: false,
  // `npm run dev:public` serves dev through a Cloudflare quick tunnel (for Meta callbacks/webhooks).
  allowedDevOrigins: ["*.trycloudflare.com"],
  serverExternalPackages: ["bullmq", "ioredis", "pg", "@node-rs/argon2", "sharp", "playwright-core"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "placehold.co" },
      { protocol: "https", hostname: "*.cdninstagram.com" },
      { protocol: "https", hostname: "*.r2.cloudflarestorage.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
