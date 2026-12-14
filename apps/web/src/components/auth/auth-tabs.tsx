"use client";

import { LogIn, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/cn";

/** Segmented Log in / Create account switch shown on the two entry pages (keeps ?next=). */
export function AuthTabs({ login, signup }: { login: string; signup: string }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  if (pathname !== "/login" && pathname !== "/signup") return null;
  const next = sp.get("next");
  const q = next ? `?next=${encodeURIComponent(next)}` : "";
  const tab = (href: "/login" | "/signup", label: string, Icon: typeof LogIn) => {
    const active = pathname === href;
    return (
      <Link
        href={`${href}${q}`}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition",
          active ? "bg-foreground text-background shadow-lift" : "text-muted hover:text-foreground",
        )}
      >
        <Icon className="size-4" aria-hidden />
        {label}
      </Link>
    );
  };
  return (
    <nav className="flex gap-1 rounded-2xl bg-surface-muted p-1.5">
      {tab("/login", login, LogIn)}
      {tab("/signup", signup, Plus)}
    </nav>
  );
}
