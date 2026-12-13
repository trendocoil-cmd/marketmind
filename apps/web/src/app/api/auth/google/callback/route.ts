import { brand, createLogger } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { upsertGoogleUser } from "@marketmind/services/auth";
import { rateLimit } from "@marketmind/services/rate-limit";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getLocale } from "@/i18n/server";
import { clientIp } from "@/lib/request";
import { startSession } from "@/lib/session";

const log = createLogger("google-oauth");

export async function GET(request: Request) {
  const url = new URL(request.url);
  const fail = () => NextResponse.redirect(new URL("/login?error=google", brand.appUrl));
  const jar = await cookies();
  const raw = jar.get("mm_google_oauth")?.value;
  jar.delete({ name: "mm_google_oauth", path: "/api/auth/google" });
  try {
    await rateLimit("login", `google:${await clientIp()}`);
    const saved = raw ? (JSON.parse(raw) as { state: string; verifier: string; next: string }) : null;
    const code = url.searchParams.get("code");
    if (!saved || !code || url.searchParams.get("state") !== saved.state) return fail();

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: `${brand.appUrl}/api/auth/google/callback`,
        grant_type: "authorization_code",
        code_verifier: saved.verifier,
      }),
    });
    if (!tokenRes.ok) throw new Error(`token ${tokenRes.status}`);
    const { access_token } = (await tokenRes.json()) as { access_token: string };
    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${access_token}` } });
    if (!infoRes.ok) throw new Error(`userinfo ${infoRes.status}`);
    const info = (await infoRes.json()) as { sub: string; email: string; email_verified: boolean; name?: string; picture?: string };

    const user = await upsertGoogleUser({ sub: info.sub, email: info.email, emailVerified: info.email_verified, name: info.name, picture: info.picture }, await getLocale());
    if (user.status !== "ACTIVE") return fail();
    await startSession(user.id);
    const hasBusiness = await prisma.teamMember.count({ where: { userId: user.id } });
    return NextResponse.redirect(new URL(saved.next || (hasBusiness ? "/app" : "/onboarding"), brand.appUrl));
  } catch (e) {
    log.warn("failed", { error: String(e) });
    return fail();
  }
}
