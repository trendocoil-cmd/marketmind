import { AGENTS } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { NextResponse } from "next/server";
import { businessCtx } from "@/lib/session";

/** Polled by "AI working" screens. */
export async function GET(_req: Request, { params }: RouteContext<"/api/runs/[id]">) {
  try {
    const ctx = await businessCtx();
    const { id } = await params;
    const run = await prisma.agentRun.findFirst({ where: { id, businessId: ctx.business.id }, select: { id: true, agent: true, status: true, progressMsg: true, finishedAt: true } });
    if (!run) return NextResponse.json({ error: "Not found" }, { status: 404 });
    // Show the latest activity of the whole team while the run is in progress.
    const latest = await prisma.agentRun.findFirst({ where: { businessId: ctx.business.id, status: "RUNNING" }, orderBy: { startedAt: "desc" }, select: { agent: true, progressMsg: true } });
    return NextResponse.json({ ...run, activeAgent: latest?.agent ?? null, activeMsg: latest?.progressMsg ?? null, known: AGENTS.length });
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}
