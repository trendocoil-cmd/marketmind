import { AppError } from "@marketmind/core";
import type { Business, TeamRole } from "@marketmind/db";

/** Role-based access control for business members. Checked server-side on every mutation. */
export type Permission =
  | "content.view"
  | "content.create"
  | "content.edit"
  | "content.approve"
  | "content.publish"
  | "content.delete"
  | "media.upload"
  | "media.delete"
  | "campaign.manage"
  | "analytics.view"
  | "brand.edit"
  | "social.manage"
  | "billing.view"
  | "billing.manage"
  | "team.manage"
  | "settings.manage"
  | "business.delete";

const ALL: Permission[] = [
  "content.view", "content.create", "content.edit", "content.approve", "content.publish", "content.delete", "media.upload", "media.delete",
  "campaign.manage", "analytics.view", "brand.edit", "social.manage", "billing.view", "billing.manage", "team.manage", "settings.manage", "business.delete",
];

const ROLE_PERMISSIONS: Record<TeamRole, Permission[]> = {
  OWNER: ALL,
  ADMIN: ALL.filter((p) => p !== "business.delete" && p !== "billing.manage"),
  MARKETING_MANAGER: ["content.view", "content.create", "content.edit", "content.approve", "content.publish", "media.upload", "campaign.manage", "analytics.view", "brand.edit"],
  VIEWER: ["content.view", "analytics.view"],
};

export function can(role: TeamRole, permission: Permission, business?: Pick<Business, "allowTeamApproval" | "requireOwnerApproval">): boolean {
  if (!ROLE_PERMISSIONS[role].includes(permission)) return false;
  if (permission === "content.approve" && business) {
    if (business.requireOwnerApproval) return role === "OWNER";
    if (!business.allowTeamApproval) return role === "OWNER" || role === "ADMIN";
  }
  return true;
}

export function assertCan(role: TeamRole, permission: Permission, business?: Pick<Business, "allowTeamApproval" | "requireOwnerApproval">): void {
  if (!can(role, permission, business)) throw new AppError("FORBIDDEN", `Role ${role} cannot ${permission}`);
}

export function permissionsFor(role: TeamRole): Permission[] {
  return ROLE_PERMISSIONS[role];
}
