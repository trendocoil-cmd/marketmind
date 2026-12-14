#!/usr/bin/env node
/**
 * Dev with a temporary public HTTPS address (Cloudflare quick tunnel), so Meta can reach this computer:
 * Instagram login callback, WhatsApp webhook, and media URLs that Instagram/WhatsApp download.
 * The address changes on every run: update it in the Meta app (the script prints exactly what to paste).
 *   npm run dev:public
 */
import { spawn } from "node:child_process";

const tunnel = spawn("cloudflared", ["tunnel", "--no-autoupdate", "--url", "http://localhost:3000"], { stdio: ["ignore", "pipe", "pipe"] });
let started = false;
const onData = (buf) => {
  const m = !started && /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(buf));
  if (!m) return;
  started = true;
  const url = m[0];
  console.log(`
Public address: ${url}
Open the app at that address (log in again there).

Paste into the Meta app (developers.facebook.com):
  Instagram → API setup with Instagram login → Business login settings → OAuth redirect URI:
    ${url}/api/social/instagram/callback
  WhatsApp → Configuration → Webhook:
    Callback URL: ${url}/api/webhooks/whatsapp
    Verify token: the value of WHATSAPP_VERIFY_TOKEN in .env
    Webhook fields: subscribe to "messages"
`);
  const dev = spawn("npm", ["run", "dev"], { stdio: "inherit", env: { ...process.env, APP_URL: url, NEXT_PUBLIC_APP_URL: url, PUBLIC_TUNNEL: "1" } });
  dev.on("exit", (code) => { tunnel.kill(); process.exit(code ?? 0); });
};
tunnel.stdout.on("data", onData);
tunnel.stderr.on("data", onData);
tunnel.on("exit", (code) => { if (!started) { console.error("cloudflared failed to start (brew install cloudflared)"); process.exit(code ?? 1); } });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { tunnel.kill(); process.exit(0); });
