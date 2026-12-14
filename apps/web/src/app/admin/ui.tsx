import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Panel({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-surface shadow-soft", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
          {title && <h2 className="font-semibold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: string | false }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted">{head.map((h, i) => <th key={i} className="whitespace-nowrap px-4 py-2.5 text-start font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
      {empty && <p className="px-4 py-8 text-center text-sm text-muted">{empty}</p>}
    </div>
  );
}

export const td = "px-4 py-2.5 align-middle";
export const input = "h-9 rounded-lg border border-border bg-surface px-2.5 text-sm";

export function SearchBox({ q, placeholder, action }: { q: string; placeholder: string; action: string }) {
  return (
    <form action={action}>
      <input name="q" defaultValue={q} placeholder={placeholder} className={cn(input, "w-64")} />
    </form>
  );
}
