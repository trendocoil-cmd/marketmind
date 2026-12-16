import { NextResponse, type NextRequest } from "next/server";

/**
 * Edge-of-app checks (optimistic — real authorization happens in every page/action/route):
 *  1. Signed-out visitors hitting private areas are sent to /login (no DB call here).
 *  2. Mutating /api requests must come from our own origin (CSRF). Webhooks are exempt
 *     because they authenticate with provider signatures instead.
 */
const PRIVATE_PREFIXES = ["/app", "/admin", "/onboarding"];
const SESSION_COOKIE = "mm_session";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    if (!request.cookies.get(SESSION_COOKIE)?.value) {
      const url = new URL("/login", request.url);
      url.searchParams.set("next", pathname + search);
      return NextResponse.redirect(url);
    }
  }

  if (pathname.startsWith("/api/") && !pathname.startsWith("/api/webhooks/") && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    const origin = request.headers.get("origin");
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (!origin || !host || new URL(origin).host !== host) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/app/:path*", "/admin/:path*", "/onboarding/:path*", "/api/:path*"],
};
//ssa