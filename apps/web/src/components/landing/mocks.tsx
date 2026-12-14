import {
  Bookmark,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  Clapperboard,
  Ellipsis,
  Heart,
  LayoutDashboard,
  Images,
  MessageCircle,
  PenLine,
  Send,
  Settings,
  Sparkles,
  Wand2,
} from "lucide-react";
import type { ReactNode } from "react";
import { WhatsAppIcon } from "@/components/icons";
import type { Messages } from "@/i18n/messages";
import { cn } from "@/lib/cn";

/**
 * The product, drawn in HTML/CSS (no screenshots): crisp at every size, nothing to download,
 * and it can't fall out of date with a re-skin. Text is the demo café account.
 * `select-none` + no touch callout = no copy/save menu on long-press.
 */
type Mock = Messages<"landing">["mock"];

const NO_SAVE = "select-none [-webkit-touch-callout:none]";
const NAV_ICONS = [LayoutDashboard, CalendarDays, Wand2, Images, Clapperboard, ChartNoAxesCombined, Settings];
const THUMBS = [
  "bg-[linear-gradient(135deg,#f6c177,#e0894a)]",
  "bg-[linear-gradient(135deg,#7c5cff,#e95d9a)]",
  "bg-[linear-gradient(135deg,#34d399,#0e9f6e)]",
];

function Thumb({ i, className }: { i: number; className?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-lg text-white", THUMBS[i % 3], className)}>
      {i === 0 ? <Clapperboard className="size-[45%]" /> : <Sparkles className="size-[40%] opacity-80" />}
    </span>
  );
}

function BrowserFrame({ url, children, className }: { url: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_30px_80px_-30px_rgba(30,20,80,0.25)]", className)}>
      <div className="flex items-center gap-3 border-b border-border bg-surface-muted/60 px-3 py-2 sm:px-4 sm:py-2.5" dir="ltr">
        <span className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
          <span className="size-2.5 rounded-full bg-border" />
        </span>
        <span className="mx-auto w-full max-w-md truncate rounded-md border border-border bg-surface px-3 py-1 text-center text-[11px] text-muted sm:text-xs">{url}</span>
        <span className="hidden w-12 sm:block" aria-hidden />
      </div>
      {children}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3 sm:p-4">
      <div className="truncate text-[11px] text-muted sm:text-xs">{label}</div>
      <div className={cn("mt-1 text-xl font-bold tabular-nums sm:text-2xl", accent && "text-brand")}>{value}</div>
    </div>
  );
}

function PendingList({ m, count = 3 }: { m: Mock; count?: number }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3 sm:p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold sm:text-sm">{m.pendingTitle}</span>
        <span className="text-[11px] font-medium text-brand sm:text-xs">{m.viewAll}</span>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {m.items.slice(0, count).map((it, i) => (
          <li key={it.title} className="flex items-center gap-3 py-2">
            <Thumb i={i} className="size-9 sm:size-10" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium sm:text-sm">{it.title}</div>
              <div className="mt-0.5 flex items-center gap-2 text-[10px] text-muted sm:text-[11px]">
                {it.type}
                <span className="rounded-full bg-amber-50 px-1.5 py-px font-medium text-amber-700">{m.pending}</span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Week({ m }: { m: Mock }) {
  // Which day holds which post (index into THUMBS); fixed so server and client render the same.
  const slots: (number | null)[] = [null, 1, null, 0, 2, null, 1];
  return (
    <div className="rounded-xl border border-border bg-surface p-3 sm:p-4">
      <div className="mb-3 text-xs font-semibold sm:text-sm">{m.weekTitle}</div>
      <div className="grid grid-cols-7 gap-1.5">
        {m.weekdays.map((d, i) => (
          <div key={i} className="flex flex-col items-center gap-1.5">
            <span className="text-[10px] text-muted">{d}</span>
            <span className={cn("text-[11px] font-semibold tabular-nums", i === 1 && "grid size-5 place-items-center rounded-full bg-foreground text-background")}>{14 + i}</span>
            <span className={cn("h-10 w-full rounded-md", slots[i] === null ? "bg-surface-muted" : THUMBS[slots[i]!])} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Phone with an Instagram-style post waiting for approval. */
export function PhoneMock({ m, className }: { m: Mock; className?: string }) {
  return (
    <div className={cn("rounded-[2.2rem] border border-border bg-surface p-2 shadow-[0_30px_70px_-25px_rgba(30,20,80,0.35)]", className)}>
      <div className="overflow-hidden rounded-[1.75rem] border border-border bg-surface">
        <div className="flex items-center gap-2 px-3 py-2.5">
          <span className="grid size-7 place-items-center rounded-full bg-[linear-gradient(135deg,#f58529,#dd2a7b,#8134af)] p-[2px]">
            <span className="grid size-full place-items-center rounded-full bg-surface text-[9px] font-bold text-brand">IG</span>
          </span>
          <span className="text-xs font-semibold" dir="ltr">{m.handle}</span>
          <Ellipsis className="ms-auto size-4 text-muted" />
        </div>
        <div className="relative grid aspect-square place-items-center overflow-hidden bg-[linear-gradient(150deg,#7c5cff,#c056c8_55%,#f06d8f)] px-4 text-center">
          <span className="absolute -end-10 -top-10 size-32 rounded-full bg-white/10" aria-hidden />
          <span className="absolute -bottom-12 -start-8 size-36 rounded-full bg-white/10" aria-hidden />
          <span className="relative text-lg font-bold leading-tight text-white sm:text-xl">{m.postTitle}</span>
          <span className="absolute bottom-3 text-[10px] text-white/80">{m.business}</span>
        </div>
        <div className="flex items-center gap-3 px-3 pt-2.5 text-foreground/80">
          <Heart className="size-4" />
          <MessageCircle className="size-4" />
          <Send className="size-4" />
          <Bookmark className="ms-auto size-4" />
        </div>
        <p className="line-clamp-2 px-3 pt-1.5 text-[11px] leading-snug">
          <span className="font-semibold" dir="ltr">{m.handle}</span> {m.caption}
        </p>
        <div className="m-2.5 mt-3 flex items-center gap-2 rounded-2xl bg-foreground p-2.5 text-background">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] font-semibold">{m.pending}</div>
            <div className="truncate text-[10px] text-background/60">{m.publishAt}</div>
          </div>
          <span className="flex items-center gap-1 rounded-xl bg-background px-3 py-1.5 text-[11px] font-semibold text-foreground">
            <Check className="size-3.5" />
            {m.approve}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Hero visual: dashboard in a browser window + the phone overlapping it — same composition on every screen size. */
export function ProductMock({ m, className }: { m: Mock; className?: string }) {
  return (
    <div role="img" aria-label={m.aria} className={cn("relative", NO_SAVE, className)}>
      <div aria-hidden className="contents">
        <BrowserFrame url={m.url}>
          <div className="flex bg-surface-muted/40 text-start">
            <aside className="hidden w-52 shrink-0 flex-col gap-0.5 border-e border-border bg-surface p-3 lg:flex">
              <div className="mb-3 flex items-center gap-2 rounded-xl px-2 py-1.5">
                <span className="grid size-8 place-items-center rounded-lg bg-brand-50 text-sm font-bold text-brand">{m.business.slice(0, 1)}</span>
                <span className="text-sm font-semibold">{m.business}</span>
                <ChevronDown className="ms-auto size-4 text-muted" />
              </div>
              {m.nav.map((label, i) => {
                const Icon = NAV_ICONS[i] ?? LayoutDashboard;
                return (
                  <span key={label} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm", i === 0 ? "bg-brand-50 font-medium text-brand" : "text-muted")}>
                    <Icon className="size-4" />
                    {label}
                  </span>
                );
              })}
            </aside>
            <div className="min-w-0 flex-1 p-3 pb-28 sm:p-5 sm:pb-5">
              <div className="mb-3 flex items-start justify-between gap-3 sm:mb-4">
                <div className="min-w-0">
                  <div className="truncate text-base font-bold sm:text-xl">{m.greeting}</div>
                  <div className="truncate text-[11px] text-muted sm:text-sm">{m.greetingSub}</div>
                </div>
                <span className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium sm:flex">
                  <PenLine className="size-3.5 text-brand" />
                  {m.nav[2]}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
                {m.stats.map((s, i) => (
                  <div key={s.label} className={cn(i === 2 && "hidden sm:block")}>
                    <Stat label={s.label} value={s.value} accent={i === 0} />
                  </div>
                ))}
              </div>
              <div className="mt-2 grid gap-2 sm:mt-3 sm:gap-3 md:grid-cols-[1.25fr_1fr]">
                <PendingList m={m} />
                <div className="hidden md:block">
                  <Week m={m} />
                </div>
              </div>
            </div>
          </div>
        </BrowserFrame>
        <PhoneMock
          m={m}
          className="relative z-10 mx-auto -mt-24 w-[64%] max-w-[17rem] sm:absolute sm:-bottom-10 sm:end-4 sm:mt-0 sm:w-[30%] md:end-6 lg:-bottom-14 lg:end-[-4.5rem] lg:w-[22%]"
        />
      </div>
    </div>
  );
}

/* ───── Small mocks for the three product cards ───── */

export function CalendarMock({ m }: { m: Mock }) {
  // 5 weeks; some days carry a post (index into THUMBS).
  const posts: Record<number, number> = { 1: 1, 3: 0, 6: 2, 9: 1, 11: 0, 15: 2, 17: 1, 20: 0, 23: 1, 25: 2, 28: 0, 30: 1, 33: 2 };
  return (
    <div className={cn("flex size-full flex-col bg-surface p-3 sm:p-4", NO_SAVE)} aria-hidden>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-semibold">{m.month}</span>
        <span className="rounded-md bg-surface-muted px-2 py-0.5 text-[10px] font-medium text-muted">{m.nav[1]}</span>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[9px] text-muted">
        {m.weekdays.map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <div className="mt-1 grid flex-1 grid-cols-7 grid-rows-5 gap-1">
        {Array.from({ length: 35 }, (_, i) => {
          // December 2026 starts on a Tuesday (column 2 in a Sunday-first week).
          const day = i - 1;
          const outside = day < 1 || day > 31;
          return (
          <span key={i} className={cn("flex flex-col rounded-md border border-border/70 p-0.5", outside && "opacity-40")}>
            <span className="text-[8px] tabular-nums text-muted">{day < 1 ? 30 + day : day > 31 ? day - 31 : day}</span>
            {!outside && posts[i] !== undefined && <span className={cn("mt-auto h-1.5 rounded-full", THUMBS[posts[i]])} />}
          </span>
          );
        })}
      </div>
    </div>
  );
}

export function ApprovalMock({ m }: { m: Mock }) {
  return (
    <div className={cn("flex size-full flex-col bg-[#efeae2] p-3 sm:p-4", NO_SAVE)} aria-hidden>
      <div className="mb-3 flex items-center gap-2">
        <span className="grid size-7 place-items-center rounded-full bg-[#25D366] text-white"><WhatsAppIcon className="size-4" /></span>
        <span className="text-xs font-semibold text-[#111b21]">MarketMind AI</span>
      </div>
      <div className="w-[85%] max-w-xs rounded-xl rounded-ss-sm bg-white p-2 shadow-sm">
        <div className="flex gap-2">
          <Thumb i={1} className="size-14" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[#111b21]">{m.postTitle}</div>
            <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-[#54656f]">{m.caption}</div>
          </div>
        </div>
        <div className="mt-2 text-[11px] text-[#111b21]">{m.waMsg}</div>
        <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-black/5 pt-2 text-center text-[11px] font-semibold text-[#00a884]">
          <span className="rounded-md bg-[#00a884]/10 py-1">{m.approve}</span>
          <span className="rounded-md bg-[#00a884]/10 py-1">{m.change}</span>
        </div>
      </div>
      <div className="ms-auto mt-2 w-fit max-w-[70%] rounded-xl rounded-se-sm bg-[#d9fdd3] px-2.5 py-1.5 text-[11px] text-[#111b21] shadow-sm">
        ✓ {m.approve}
      </div>
    </div>
  );
}

export function AnalyticsMock({ m }: { m: Mock }) {
  const stats = [
    { label: m.reach, value: "10.3K" },
    { label: m.engagement, value: "7%" },
    { label: m.followers, value: "2.1K" },
  ];
  return (
    <div className={cn("flex size-full flex-col bg-surface p-3 sm:p-4", NO_SAVE)} aria-hidden>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-semibold">{m.nav[5]}</span>
        <span className="rounded-md bg-surface-muted px-2 py-0.5 text-[10px] font-medium text-muted">{m.last30}</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {stats.map((s) => (
          <div key={s.label} className="rounded-lg border border-border p-2">
            <div className="truncate text-[9px] text-muted">{s.label}</div>
            <div className="text-sm font-bold tabular-nums">{s.value}</div>
          </div>
        ))}
      </div>
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="mt-3 w-full flex-1">
        <defs>
          <linearGradient id="mock-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[25, 50, 75].map((y) => <line key={y} x1="0" x2="300" y1={y} y2={y} stroke="var(--border)" strokeWidth="1" />)}
        <path d="M0 80 L25 74 L50 77 L75 64 L100 68 L125 55 L150 60 L175 42 L200 50 L225 34 L250 40 L275 22 L300 26 L300 100 L0 100 Z" fill="url(#mock-area)" />
        <path d="M0 80 L25 74 L50 77 L75 64 L100 68 L125 55 L150 60 L175 42 L200 50 L225 34 L250 40 L275 22 L300 26" fill="none" stroke="var(--brand)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
