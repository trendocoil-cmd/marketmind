"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";

/** Multi/single select rendered as chips; submits as `name[]` (multi) or `name` (single). */
export function ChipGroup({ name, options, defaultValue = [], multiple = true, max, className }: {
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string[];
  multiple?: boolean;
  max?: number;
  className?: string;
}) {
  const [selected, setSelected] = useState<string[]>(defaultValue);
  const toggle = (v: string) =>
    setSelected((cur) => {
      if (!multiple) return [v];
      if (cur.includes(v)) return cur.filter((x) => x !== v);
      if (max && cur.length >= max) return [...cur.slice(1), v];
      return [...cur, v];
    });
  return (
    <div className={cn("flex flex-wrap gap-2", className)} role={multiple ? "group" : "radiogroup"}>
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            role={multiple ? "checkbox" : "radio"}
            aria-checked={on}
            onClick={() => toggle(o.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition",
              on ? "border-brand bg-brand-50 text-brand-700 shadow-soft" : "border-border bg-surface text-foreground hover:border-brand/40",
            )}
          >
            {on && <Check className="size-3.5" strokeWidth={3} />}
            {o.label}
          </button>
        );
      })}
      {selected.map((v) => <input key={v} type="hidden" name={multiple ? `${name}[]` : name} value={v} />)}
    </div>
  );
}

export function ColorPicker({ name, defaultValue = [], addLabel, max = 6 }: { name: string; defaultValue?: string[]; addLabel: string; max?: number }) {
  const [colors, setColors] = useState<string[]>(defaultValue.length ? defaultValue : ["#6D4AFF"]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {colors.map((c, i) => (
        <div key={i} className="group relative">
          <label className="block size-11 cursor-pointer overflow-hidden rounded-xl border border-border shadow-soft" style={{ background: c }}>
            <input type="color" value={c} onChange={(e) => setColors((cur) => cur.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)))} className="size-full cursor-pointer opacity-0" aria-label={c} />
          </label>
          <button type="button" onClick={() => setColors((cur) => cur.filter((_, j) => j !== i))} className="absolute -end-1.5 -top-1.5 hidden size-5 place-items-center rounded-full bg-foreground text-[10px] text-background group-hover:grid" aria-label="remove">✕</button>
          <input type="hidden" name={`${name}[]`} value={c} />
        </div>
      ))}
      {colors.length < max && (
        <button type="button" onClick={() => setColors((cur) => [...cur, "#FF5C8A"])} className="h-11 rounded-xl border border-dashed border-border px-3 text-sm text-muted hover:border-brand hover:text-brand">
          + {addLabel}
        </button>
      )}
    </div>
  );
}
