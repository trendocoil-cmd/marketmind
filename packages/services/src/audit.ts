import { createLogger, toAppError } from "@marketmind/core";
import { prisma, type Prisma } from "@marketmind/db";

const log = createLogger("audit");

export interface AuditInput {
  action: string; // "content.approved" | "subscription.changed" | "social.connected" | ...
  actorId?: string | null;
  businessId?: string | null;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/** Append-only audit trail of important actions. Never throws (auditing must not break the action). */
export async function audit(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({ data: { ...input, actorId: input.actorId ?? null, businessId: input.businessId ?? null } });
  } catch (err) {
    log.error("audit.write.failed", { action: input.action, error: (err as Error).message });
  }
}

/** Technical error log for the admin panel. The user only ever sees a friendly message. */
export async function recordError(source: string, err: unknown, ctx: { businessId?: string | null; context?: Prisma.InputJsonValue } = {}) {
  const e = toAppError(err);
  log.error("error", { source, code: e.code, message: e.message });
  try {
    await prisma.systemError.create({
      data: { source, code: e.code, message: e.message.slice(0, 2000), stack: e.stack?.slice(0, 4000), businessId: ctx.businessId ?? null, context: ctx.context },
    });
  } catch {
    /* logging must never throw */
  }
}
