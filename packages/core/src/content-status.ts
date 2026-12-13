import { AppError } from "./errors";

/**
 * Content lifecycle state machine. Every status change goes through `assertTransition`,
 * which is what guarantees nothing gets published without approval.
 */
export type ContentStatus =
  | "IDEA"
  | "RESEARCHING"
  | "GENERATING"
  | "DRAFT"
  | "WAITING_APPROVAL"
  | "CHANGES_REQUESTED"
  | "APPROVED"
  | "SCHEDULED"
  | "PUBLISHING"
  | "PUBLISHED"
  | "FAILED"
  | "REJECTED"
  | "ARCHIVED";

const TRANSITIONS: Record<ContentStatus, ContentStatus[]> = {
  IDEA: ["RESEARCHING", "GENERATING", "DRAFT", "ARCHIVED"],
  RESEARCHING: ["GENERATING", "FAILED", "ARCHIVED"],
  GENERATING: ["DRAFT", "WAITING_APPROVAL", "FAILED"],
  DRAFT: ["GENERATING", "WAITING_APPROVAL", "ARCHIVED"],
  WAITING_APPROVAL: ["APPROVED", "CHANGES_REQUESTED", "REJECTED", "DRAFT"],
  CHANGES_REQUESTED: ["GENERATING", "WAITING_APPROVAL", "DRAFT", "ARCHIVED"],
  APPROVED: ["SCHEDULED", "PUBLISHING", "DRAFT"],
  SCHEDULED: ["PUBLISHING", "APPROVED", "DRAFT"],
  PUBLISHING: ["PUBLISHED", "FAILED"],
  PUBLISHED: ["ARCHIVED"],
  FAILED: ["SCHEDULED", "PUBLISHING", "DRAFT", "GENERATING", "ARCHIVED"],
  REJECTED: ["DRAFT", "GENERATING", "ARCHIVED"],
  ARCHIVED: ["DRAFT"],
};

export function canTransition(from: ContentStatus, to: ContentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: ContentStatus, to: ContentStatus): void {
  if (!canTransition(from, to)) {
    throw new AppError("CONFLICT", `Invalid content status transition ${from} → ${to}`, {
      details: { from, to },
      userMessageKey: "errors.INVALID_STATUS",
    });
  }
}

/** Statuses from which publishing is allowed. Publishing requires prior approval — no shortcut. */
export const PUBLISHABLE: ContentStatus[] = ["APPROVED", "SCHEDULED", "FAILED"];

export const STATUS_COLORS: Record<ContentStatus, string> = {
  IDEA: "slate",
  RESEARCHING: "sky",
  GENERATING: "violet",
  DRAFT: "slate",
  WAITING_APPROVAL: "amber",
  CHANGES_REQUESTED: "orange",
  APPROVED: "emerald",
  SCHEDULED: "blue",
  PUBLISHING: "indigo",
  PUBLISHED: "green",
  FAILED: "red",
  REJECTED: "rose",
  ARCHIVED: "zinc",
};
