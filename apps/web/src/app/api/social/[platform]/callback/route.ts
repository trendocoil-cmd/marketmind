import { brand, createLogger } from "@marketmind/core";
import { recordError } from "@marketmind/services/audit";
import { saveConnections, socialProvider } from "@marketmind/services/social/connections";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { businessCtx } from "@/lib/session";

const log = createLogger("social-oauth");
const PLATFORMS = { instagram: "INSTAGRAM", facebook: "FACEBOOK" } as const;

export async function GET(request: Request, { params }: RouteContext<"/api/social/[platform]/callback">) {
  const { platform } = await params;
  const p = PLATFORMS[platform as keyof typeof PLATFORMS];
  const url = new URL(request.url);
  const jar = await cookies();
  const raw = jar.get("mm_social_oauth")?.value;
  jar.delete({ name: "mm_social_oauth", path: "/api/social" });
  const saved = raw ? (JSON.parse(raw) as { state: string; verifier?: string; businessId: string; back: string }) : null;
  const back = (status: string) => {
    const target = new URL(saved?.back ?? "/app/social", brand.appUrl);
    target.searchParams.set("social", status);
    return NextResponse.redirect(target);
  };
  if (!p || !saved) return back("error");
  if (url.searchParams.get("error")) return back("denied");
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("state") !== saved.state) return back("error");
  try {
    const ctx = await businessCtx("social.manage");
    if (ctx.business.id !== saved.businessId) return back("error");
    const accounts = await socialProvider(p).exchangeCode(code, `${brand.appUrl}/api/social/${platform}/callback`, saved.verifier);
    if (!accounts.length) return back("no_account");
    await saveConnections(ctx.business.id, p, accounts, ctx.user.id);
    return back("connected");
  } catch (e) {
    log.warn("callback.failed", { error: String(e) });
    await recordError("social:oauth", e, { businessId: saved.businessId });
    const code = (e as { code?: string }).code;
    return back(code === "PLAN_LIMIT_REACHED" ? "limit" : "error");
  }
}
