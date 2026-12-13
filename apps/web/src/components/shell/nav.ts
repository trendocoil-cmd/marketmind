import type { Permission } from "@marketmind/services/permissions";

export type NavKey = "dashboard" | "aiTeam" | "calendar" | "create" | "posts" | "reels" | "campaigns" | "media" | "analytics" | "assistant" | "social" | "billing" | "settings";

export interface NavItem {
  key: NavKey;
  href: string;
  icon: string;
  group: "main" | "content" | "growth" | "account";
  permission?: Permission;
}

export const NAV: NavItem[] = [
  { key: "dashboard", href: "/app", icon: "LayoutDashboard", group: "main" },
  { key: "aiTeam", href: "/app/team", icon: "Bot", group: "main" },
  { key: "assistant", href: "/app/assistant", icon: "MessageSquareText", group: "main", permission: "content.create" },
  { key: "calendar", href: "/app/calendar", icon: "CalendarDays", group: "content" },
  { key: "create", href: "/app/create", icon: "WandSparkles", group: "content", permission: "content.create" },
  { key: "posts", href: "/app/posts", icon: "Image", group: "content" },
  { key: "reels", href: "/app/reels", icon: "Clapperboard", group: "content" },
  { key: "campaigns", href: "/app/campaigns", icon: "Megaphone", group: "content" },
  { key: "media", href: "/app/media", icon: "FolderOpen", group: "content" },
  { key: "analytics", href: "/app/analytics", icon: "ChartNoAxesCombined", group: "growth", permission: "analytics.view" },
  { key: "social", href: "/app/social", icon: "Share2", group: "growth" },
  { key: "billing", href: "/app/billing", icon: "CreditCard", group: "account", permission: "billing.view" },
  { key: "settings", href: "/app/settings", icon: "Settings", group: "account" },
];
