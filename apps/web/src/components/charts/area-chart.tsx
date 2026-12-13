"use client";

import { useMemo, useRef, useState } from "react";

/** Single-series area chart with crosshair + tooltip. One series → no legend; values in text ink. */
export function AreaChart({ data, valueLabel, locale, height = 220 }: { data: { date: string; value: number }[]; valueLabel: string; locale: string; height?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 800;
  const H = height;
  const pad = { t: 12, r: 8, b: 24, l: 8 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const df = useMemo(() => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }), [locale]);
  const x = (i: number) => pad.l + (i / Math.max(1, data.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(data.length - 1)},${H - pad.b} L${x(0)},${H - pad.b} Z`;
  const ticks = data.length > 1 ? [0, Math.floor((data.length - 1) / 2), data.length - 1] : [0];

  function onMove(e: React.PointerEvent) {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !data.length) return;
    const rel = (e.clientX - r.left) / r.width; // container is dir="ltr", so time runs left→right
    setHover(Math.max(0, Math.min(data.length - 1, Math.round(rel * (data.length - 1)))));
  }

  const h = hover !== null ? data[hover] : null;
  return (
    <div className="relative" dir="ltr">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none" style={{ height }} preserveAspectRatio="none" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={valueLabel}>
        <defs>
          <linearGradient id="area-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="var(--border)" />
        <path d={area} fill="url(#area-fill)" />
        <path d={line} fill="none" stroke="var(--brand)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {h && hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="var(--muted)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
      </svg>
      {h && hover !== null && (
        <>
          <span className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-brand" style={{ left: `${(x(hover) / W) * 100}%`, top: y(h.value) }} />
          <div className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs shadow-lift" style={{ left: `${Math.min(90, Math.max(10, (x(hover) / W) * 100))}%` }}>
            <div className="text-muted">{df.format(new Date(h.date))}</div>
            <div className="font-semibold tabular-nums">{new Intl.NumberFormat(locale).format(h.value)} {valueLabel}</div>
          </div>
        </>
      )}
      <div className="relative mt-1 h-4 text-[11px] text-muted">
        {ticks.map((i) => (
          <span key={i} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${Math.min(95, Math.max(5, (x(i) / W) * 100))}%` }}>{df.format(new Date(data[i]!.date))}</span>
        ))}
      </div>
    </div>
  );
}
