import { createLogger, type JobPayloads } from "@marketmind/core";
import { prisma } from "@marketmind/db";
import { dispatch } from "../jobs/dispatch";
import { notify } from "../notifications";
import { submitForApproval } from "./workflow";

const log = createLogger("recover");

/** Longer than the slowest healthy production (AI clips may render for 30 minutes, then the Reel is composed). */
export const STUCK_AFTER_MS = 50 * 60_000;

/**
 * Safety net: content must never sit "in production" forever because a job died without a word (server restart,
 * out of memory). Every stuck item ends in one of three places:
 *  - a Reel whose footage is ready is composed again, once (no AI is paid for twice),
 *  - content that already has a finished version (a change request died) goes back to approval with that version,
 *  - anything else is marked failed and the owner is told, so they can press "try again".
 */
export async function recoverStuckContent(opts: { businessId?: string; now?: Date } = {}) {
  const before = new Date((opts.now ?? new Date()).getTime() - STUCK_AFTER_MS);
  const items = await prisma.contentItem.findMany({
    where: { ...(opts.businessId ? { businessId: opts.businessId } : {}), status: { in: ["GENERATING", "RESEARCHING"] }, updatedAt: { lt: before }, business: { deletedAt: null, suspendedAt: null } },
    orderBy: { updatedAt: "asc" }, take: 50,
  });
  const out = { recomposed: 0, returned: 0, failed: 0 };
  for (const item of items) {
    try {
      const jobs = await prisma.jobRecord.findMany({ where: { businessId: item.businessId, payload: { path: ["contentItemId"], equals: item.id } }, orderBy: { createdAt: "desc" }, take: 200 });
      // A production that is still moving (each poll of a render is a new job) is left alone.
      if (jobs.some((j) => j.createdAt > before)) continue;
      await prisma.jobRecord.updateMany({ where: { id: { in: jobs.filter((j) => j.status === "RUNNING" || j.status === "QUEUED").map((j) => j.id) } }, data: { status: "FAILED", finishedAt: new Date(), error: "Died without finishing (recovered)" } });

      const compose = jobs[0]?.name === "reel.compose" ? (jobs[0].payload as unknown as JobPayloads["reel.compose"]) : null;
      const tries = compose ? jobs.filter((j) => j.name === "reel.compose" && (j.payload as { versionId?: string }).versionId === compose.versionId).length : 0;
      if (compose && compose.versionId === item.currentVersionId && tries < 2) {
        await dispatch("reel.compose", { businessId: item.businessId, contentItemId: item.id, versionId: compose.versionId, clips: compose.clips });
        out.recomposed++;
        continue;
      }
      const ready = item.currentVersionId ? await prisma.contentMedia.count({ where: { versionId: item.currentVersionId, role: "main" } }) : 0;
      const current = ready ? await prisma.contentVersion.findUnique({ where: { id: item.currentVersionId! }, select: { number: true } }) : null;
      if (item.status === "GENERATING" && current && current.number > 0) {
        const last = await prisma.approval.findFirst({ where: { contentItemId: item.id, decision: "CHANGES_REQUESTED" }, orderBy: { createdAt: "desc" }, select: { id: true } });
        await submitForApproval(item.id, { fromStatus: "GENERATING", previousApprovalId: last?.id });
        out.returned++;
        continue;
      }
      const moved = await prisma.contentItem.updateMany({ where: { id: item.id, status: item.status }, data: { status: "FAILED", lastError: "errors.INTERNAL" } });
      if (!moved.count) continue;
      await prisma.reel.updateMany({ where: { contentItemId: item.id }, data: { renderStatus: "FAILED" } });
      out.failed++;
      const topic = item.title ?? item.topic ?? "";
      await notify({
        businessId: item.businessId, type: "SYSTEM", link: `/app/content/${item.id}`, data: { contentItemId: item.id, kind: "production_failed" },
        localizedVars: {
          he: { title: "ההפקה נעצרה", body: `ההפקה של "${topic}" נעצרה בגלל תקלה אצלנו. אפשר להיכנס ולנסות שוב.` },
          en: { title: "Production stopped", body: `Producing "${topic}" stopped because of a problem on our side. Open it to try again.` },
          ar: { title: "توقّف الإنتاج", body: `إنتاج "${topic}" توقّف بسبب خلل عنّا. افتحوه وجرّبوا كمان مرة.` },
        },
      });
    } catch (err) {
      log.warn("recover.failed", { contentItemId: item.id, error: (err as Error).message });
    }
  }
  if (items.length) log.info("recover.done", { found: items.length, ...out });
  return out;
}
