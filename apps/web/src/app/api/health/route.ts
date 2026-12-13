import { prisma } from "@marketmind/db";
import { queueDriver } from "@marketmind/services/jobs/dispatch";

export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ ok: true, db: "up", queue: queueDriver(), latencyMs: Date.now() - started });
  } catch {
    return Response.json({ ok: false, db: "down" }, { status: 503 });
  }
}
