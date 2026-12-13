import { brand } from "@marketmind/core";
import { socialProvider } from "@marketmind/services/social/connections";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { businessCtx } from "@/lib/session";
import { safeNext } from "@/lib/safe-next";

const PLATFORMS = { instagram: "INSTAGRAM", facebook: "FACEBOOK" } as const;

/** Starts the official OAuth flow (Instagram Login / Meta). We never see or store the user's password. */
export async function GET(request: Request, { params }: RouteContext<"/api/social/[platform]/connect">) {
  const { platform } = await params;
  const p = PLATFORMS[platform as keyof typeof PLATFORMS];
  if (!p) return NextResponse.json({ error: "Unknown platform" }, { status: 404 });
  let ctx;
  try {
    ctx = await businessCtx("social.manage");
  } catch {
    return NextResponse.redirect(new URL("/login", brand.appUrl));
  }
  const back = safeNext(new URL(request.url).searchParams.get("back")) ?? "/app/social";
  const redirectUri = `${brand.appUrl}/api/social/${platform}/callback`;
  const start = socialProvider(p).getAuthUrl(redirectUri);
  (await cookies()).set("mm_social_oauth", JSON.stringify({ state: start.state, verifier: start.codeVerifier, businessId: ctx.business.id, back }), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/social", maxAge: 900,
  });
  return NextResponse.redirect(new URL(start.url, brand.appUrl));
}
