"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function AdminNav({ items }: { items: { href: string; label: string; icon: ReactNode }[] }) {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible">
      {items.map((i) => {
        const active = i.href === "/admin" ? path === "/admin" : path.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} className={cn("flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition", active ? "bg-brand-50 font-medium text-brand" : "text-muted hover:bg-surface-muted hover:text-foreground")}>
            {i.icon} {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
