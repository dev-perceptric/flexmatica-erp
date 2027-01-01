"use client";

import { usePathname } from "next/navigation";
import { areaOf, type Can } from "@/lib/roles";
import { plainError } from "@/lib/plainError";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { Check, CircleAlert, Copy, Eye, SearchIcon } from "./Icons";
import { Tip, useTip } from "./Floating";
import { Avatar as TwentyAvatar, Tag } from "twenty-ui/primitives/data-display";
import { Button as TwentyButton } from "twenty-ui/primitives/input";
import { Figure, type FigureName } from "./Figure";
import { Loader } from "./Loader";

import { fmtDate, fmtDateTime, fmtParts } from "@/lib/format";
import type { PlanNow } from "@/lib/plan";
import { asked, remember, screenGen, seenData } from "@/lib/screenCache";
export { clearScreens, prefetch } from "@/lib/screenCache";
export type Role = "owner" | "admin" | "member";
export type Workspace = { /** What the agency's own role lets them do. None means everything. */ can?: Can | null; id: string; name: string; currency: string; timezone: string; country: string | null; trial_ends_at: string; setup?: unknown; profile?: unknown; forms_ready?: boolean; pay_bank: boolean; pay_card: boolean; /** The parts above projects it uses: goals, releases, teams. */ above?: string[]; role: Role };
export type ViewProps = { sb: SupabaseClient; ws: Workspace; session: Session; /** Flexmatica's own plan. Null until it's loaded, and while the server can't sell one. */ plan?: PlanNow | null; planAgain?: () => void };

/** Goes up each time a kept page is shown again, so its data refreshes while what you typed stays. */
export const PageShown = createContext(0);

/**
 * A screen's tabs with their own address: `/people/<id>/emails`. Back, refresh and shared links open the same tab.
 * `base` is the screen's own path without a tab (null keeps the tab in the screen only, as in a side panel). The
 * first tab has no segment. A kept page that's shown again reads its tab from the address.
 */
export function useAddressTab<T extends string>(base: string | null, tabs: readonly T[], first: T, asked?: string): [T, (t: T) => void] {
  const read = (): T => {
    if (!base || typeof window === "undefined") return first;
    const path = window.location.pathname;
    const seg = path.startsWith(`${base}/`) ? path.slice(base.length + 1).split("/")[0] : "";
    return (tabs as readonly string[]).includes(seg) ? (seg as T) : first;
  };
  // A link from another page draws this one before the address bar changes, so the page passes on what was asked for.
  const [tab, setTab] = useState<T>(() => ((tabs as readonly string[]).includes(asked ?? "") ? (asked as T) : read()));
  const shown = useContext(PageShown);
  const [seen, setSeen] = useState(shown);
  if (shown !== seen) {
    setSeen(shown);
    if (base && window.location.pathname.startsWith(base)) setTab(read());
  }
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    if (!base) return;
    const back = () => window.location.pathname.startsWith(base) && setTab(latest.current());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [base]);
  const pick = (t: T) => {
    setTab(t);
    if (base && t !== tab) window.history.pushState(null, "", `${base}${t === first ? "" : `/${t}`}${window.location.search}`);
  };
  return [tab, pick];
}

/** True when a part sits on an opened page that isn't showing (kept loaded but inert), so window-wide keys skip it. */
export const offPage = (el: Element | null) => !el || Boolean(el.closest("[inert]"));

/** The signed-in app: who is here, their workspace and the database. Every screen reads it with useApp. */
export const AppCtx = createContext<ViewProps | null>(null);
export function useApp(): ViewProps {
  const app = useContext(AppCtx);
  if (!app) throw new Error("useApp is for screens inside the signed-in app");
  return app;
}

/** Tell every loaded page that data changed (a confirmed Ask card, for example), so lists and records reload. */
export const announceChange = () => window.dispatchEvent(new Event("app:changed"));

/**
 * Load data once, and again when `reload`is called, `key`changes or its page is shown again.
 * With `cacheAs` (a key unique across the app, carrying the workspace and record ids), the screen shows its last copy
 * at once and swaps in the fresh one when it lands. A different `cacheAs` never shows another one's data: it shows its
 * own last copy, or nothing while loading. `fresh` turns true once this key's own load has landed: an editor waits for
 * it, because typing on a remembered copy would save over what changed since.
 */
export function useLoad<T>(fn: () => Promise<T>, key: string, cacheAs?: string) {
  const shown = useContext(PageShown);
  const [state, setState] = useState<{ key: string | undefined; data: T | null; fresh: boolean }>(() => ({ key: cacheAs, data: cacheAs ? (seenData<T>(cacheAs) ?? null) : null, fresh: false }));
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  // A screen left before its answer came still keeps the answer for next time.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  useEffect(() => {
    let live = true;
    const from = screenGen();
    // A prefetch already on its way is used instead of asking twice.
    const pending = cacheAs && tick === 0 ? asked(cacheAs) : undefined;
    const load = pending ? pending.then(() => seenData<T>(cacheAs!) ?? latest.current()) : latest.current();
    load
      .then((d) => {
        if (cacheAs && (live || gone.current)) remember(cacheAs, d, from);
        if (!live) return;
        setState({ key: cacheAs, data: d, fresh: true });
        setError("");
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [key, cacheAs, tick, shown]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    window.addEventListener("app:changed", reload);
    return () => window.removeEventListener("app:changed", reload);
  }, [reload]);
  const data = state.key === cacheAs ? state.data : cacheAs ? (seenData<T>(cacheAs) ?? null) : state.data;
  const set = useCallback(
    (v: SetStateAction<T | null>) =>
      setState((s) => {
        const cur = s.key === cacheAs ? s.data : cacheAs ? (seenData<T>(cacheAs) ?? null) : s.data;
        const d = typeof v === "function" ? (v as (p: T | null) => T | null)(cur) : v;
        if (cacheAs && d != null) remember(cacheAs, d);
        return { key: cacheAs, data: d, fresh: s.key === cacheAs && s.fresh };
      }),
    [cacheAs],
  );
  return { data, error: !cacheAs || state.key === cacheAs || !data ? error : "", fresh: state.key === cacheAs && state.fresh, reload, set };
}

/** useLoad that always keeps the last copy; `key` must be unique across the app. */
export function useCached<T>(fn: () => Promise<T>, key: string) {
  return useLoad(fn, key, key);
}

/** Throw a Supabase error so useLoad shows it. */
export function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export function timeAgo(iso: string | null) {
  if (!iso) return "—";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  const future = diff < 0;
  const s = Math.abs(diff);
  const text =
    s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)}m`: s < 86400 ? `${Math.round(s / 3600)}h`: s < 86400 * 30 ? `${Math.round(s / 86400)}d`: fmtDate(iso);
  if (text === "just now" || text.includes(" ")) return text;
  return future ? `in ${text}`: `${text} ago`;
}

export function when(iso: string) {
  return fmtDateTime(iso);
}

/** A page in the app: a slim title bar, an optional toolbar, then the content. */
const HeadSlot = createContext<HTMLElement | null>(null);
/** The open tab's main button, drawn last in its page's header, so the one thing to do next is always in the same place. */
export function HeaderAction({ children }: { children: React.ReactNode }) {
  const at = useContext(HeadSlot);
  return at ? createPortal(children, at) : null;
}

/** Around tabs, so the first one's icon and line start where everything else on the page does. */
export const TAB_BAR = "px-[calc(var(--gutter)-10px)]";

export function Page({
  icon,
  title,
  count,
  actions,
  toolbar,
  tabs,
  flush = false,
  back,
  crumbs,
  onRename,
  badge,
  children,
}: {
  /** Beside the title: a record's status tag, a step chip. */
  badge?: React.ReactNode;
  /** Makes the title editable in place: one click to edit, Enter or leaving the box saves, Escape cancels. */
  onRename?: (name: string) => void;
  tabs?: React.ReactNode;
  back?: { label: string; onClick: () => void };
  /** Where this page sits, left to right, before its own title: "Data model / People". */
  crumbs?: { label: string; onClick: () => void }[];
  icon: React.ReactNode;
  title: string;
  count?: number | string;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  flush?: boolean;
  children: React.ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const trail = [...(back ? [back] : []), ...(crumbs ?? [])];
  const path = usePathname() ?? "", area = areaOf(path), can = useContext(AppCtx)?.ws.can;
  const looks = !!area && !!can && can[area] === "view" && !path.startsWith("/reports");
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-panel py-2 pr-(--gutter) pl-[calc(var(--gutter)-4px)]">
        <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1">
          {trail.map((c, i) => (
            <span key={`${i}:${c.label}`} className="contents">
              <button type="button" onClick={c.onClick} className="min-w-0 rounded-sm px-1 py-0.5 text-left text-[13px] wrap-anywhere text-muted transition-colors hover:bg-hover hover:text-ink">
                {c.label}
              </button>
              <span className="text-light">/</span>
            </span>
          ))}
          <span className="flex min-w-0 items-center gap-2.5 px-1">
            {icon ? <span className="flex size-7 shrink-0 items-center justify-center bg-signal text-white [&_*]:!text-white [&_svg]:size-4">{icon}</span> : null}
            {onRename ? (
              <EditableTitle title={title} onRename={onRename} />
            ) : (
              <h1 aria-current="page" className="slab min-w-0 text-[23px] leading-[1.2] wrap-anywhere">
                {title}
              </h1>
            )}
            {count != null ? <span className="text-[13px] text-faint tabular-nums">{count}</span> : null}
          </span>
          {badge ? <span className="flex flex-wrap items-center gap-1.5 max-md:pl-1">{badge}</span> : null}
          {looks ? <Badge tone="gray">View only</Badge> : null}
        </nav>
        {/* On a list, these are for adding something. */}
        {looks && path.split("/").length === 2 ? null : (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {actions}
            <span ref={setSlot} className="contents" />
          </div>
        )}
      </header>
      {tabs ? <div className={`shrink-0 border-b border-line bg-panel ${TAB_BAR}`}>{tabs}</div> : null}
      {toolbar ? <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-[calc(var(--gutter)-8px)] py-1">{toolbar}</div> : null}
      <div className={`min-h-0 flex-1 overflow-auto bg-panel ${flush ? "" : "px-(--gutter) py-4 md:py-6"}`}><HeadSlot value={slot}>{children}</HeadSlot></div>
    </div>
  );
}

function EditableTitle({ title, onRename }: { title: string; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => {
    const v = (draft ?? "").trim();
    setDraft(null);
    if (v && v !== title) onRename(v);
  };
  if (draft != null)
    return (
      <input
        autoFocus
        aria-label="Name"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => (e.key === "Enter" ? done() : e.key === "Escape" ? setDraft(null) : null)}
        className="slab h-8 w-[min(480px,60vw)] bg-panel px-1.5 text-[23px] leading-[1.2] outline-none shadow-focus"
      />
    );
  return (
    <h1 aria-current="page" className="-mx-1 min-w-0">
      <button type="button" title="Rename" onClick={() => setDraft(title)} className="slab max-w-full rounded-sm px-1 text-left text-[23px] leading-[1.2] wrap-anywhere hover:bg-hover">
        {title}
      </button>
    </h1>
  );
}

export function Panel({ children, className = "", frame = false }: { children: React.ReactNode; className?: string; frame?: boolean }) {
  return <div className={`rounded-lg bg-panel shadow-card ${frame ? "frame" : ""} ${className}`}>{children}</div>;
}

/** A titled part of a page: an icon, a noun, and room for actions on the right. No frame: space keeps parts apart. */
export function Section({ icon, label, count, actions, className = "", children }: { icon: React.ReactNode; label: string; count?: number; actions?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className={className}>
      <header className="flex min-h-8 flex-wrap items-center gap-2">
        <span className="flex text-muted [&_svg]:size-4">{icon}</span>
        <h2 className="min-w-0 text-[14px] font-semibold wrap-anywhere">{label}</h2>
        {count ? <span className="text-faint tabular-nums">{count}</span> : null}
        {actions ? <span className="ml-auto flex flex-wrap items-center gap-1.5">{actions}</span> : null}
      </header>
      {children}
    </section>
  );
}

/** One property of a record: its icon and name on the left, its value on the right, edited in place. */
export function Property({ icon, label, error, children }: { icon: React.ReactNode; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[128px_minmax(0,1fr)] items-start gap-x-2 sm:grid-cols-[168px_minmax(0,1fr)]">
      <span className="flex min-h-8 items-center gap-2 text-muted [&_svg]:size-4 [&_svg]:text-faint">
        {icon} {label}
      </span>
      <div className="flex min-h-8 min-w-0 flex-col justify-center">
        {children}
        {error ? (
          <p role="alert" className="px-2 pb-1 text-[12px] wrap-break-word text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** A value edited in place: plain text until the pointer or the cursor is on it. */
export const quiet = "min-h-8 w-full rounded-md bg-transparent px-2 py-1 text-left outline-none transition-[background-color,box-shadow] duration-[var(--duration-fast)] placeholder:text-faint [@media(hover:hover)]:enabled:hover:not-focus:bg-hover focus:bg-panel focus:shadow-focus aria-invalid:shadow-error max-md:text-[16px]";

/** A small caption. */
export function Fig({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <p className={`fig ${className}`}>{children}</p>;
}

/** Nothing to show yet: a line figure, a short title, one line and the button that makes the first one. `compact` is for a
 *  section inside a page instead of the whole page. */
export function Empty({ title, children, figure, action, compact = false }: { title: string; children?: React.ReactNode; figure?: FigureName; action?: React.ReactNode; compact?: boolean }) {
  return (
    <section className={`flex flex-col items-center justify-center px-6 text-center ${compact ? "py-10" : "min-h-[calc(100dvh-180px)] py-12"}`}>
      {figure ? <Figure name={figure} className={`rise ${compact ? "mb-1 w-36" : "mb-3 w-60 max-w-full"}`} /> : null}
      <h2 className={`slab rise max-w-full leading-[1.15] [--d:50ms] wrap-break-word ${compact ? "text-[20px]" : "text-[27px]"}`}>{title}</h2>
      {children ? <div className="rise mt-1 max-w-sm text-[13px] wrap-break-word text-muted [--d:80ms]">{children}</div> : null}
      {action ? <div className="rise mt-5 flex [--d:120ms] flex-wrap items-center justify-center gap-2">{action}</div> : null}
    </section>
  );
}

/** A small "i" with a tooltip that wraps, for a short recommendation next to a setting. */
export function Hint({ text, align = "center" }: { text: string; align?: "center" | "end" }) {
  const ref = useRef<HTMLSpanElement>(null);
  const tip = useTip(0);
  return (
    <span ref={ref} {...tip.handlers} tabIndex={0} aria-label={text} className="relative inline-flex size-4 shrink-0 cursor-help items-center justify-center text-faint outline-none hover:text-ink focus-visible:text-ink">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </svg>
      {tip.on ? <Tip anchor={ref} text={text} placement={align === "end" ? "top-end" : "top"} wrap /> : null}
    </span>
  );
}

/** One short error line. A technical message (a database error, a code, a missing setup step) never shows as it is. */
export function ErrorNote({ message }: { message: string }) {
  return message ? (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-[13px] text-ink">
      <CircleAlert size={16} className="mt-0.5 text-danger" />
      {plainError(message)}
    </p>
  ) : null;
}

export function Notice({ message }: { message: string }) {
  return message ? (
    <p role="status" className="flex items-start gap-2 rounded-lg bg-gray-soft px-3 py-2 text-[13px] text-ink">
      <Eye size={16} className="mt-0.5 text-muted" />
      {message}
    </p>
  ) : null;
}

/**
 * The skeleton while a screen loads, in the shape of what's coming, so nothing jumps when the data lands: `rows` for
 * a short list, `table` for a list screen (a header row, then rows of cells), `record` for a record page (a header,
 * then fields beside the activity).
 */
export function Loading({ shape = "rows" }: { shape?: "rows" | "table" | "record" } = {}) {
  if (shape === "table")
    return (
      <div className="px-(--gutter) py-4" role="status" aria-label="Loading">
        <div className="mb-3 flex items-center gap-2">
          <span className="bone h-8 w-56 rounded-md" />
          <span className="bone ml-auto h-8 w-24 rounded-md" />
        </div>
        <div className="flex h-8 items-center gap-6 border-b border-line">
          {[28, 16, 14, 12, 10].map((w, i) => (
            <span key={i} className="bone h-2.5" style={{ width: `${w}%` }} />
          ))}
        </div>
        {Array.from({ length: 12 }, (_, r) => (
          <div key={r} className="flex h-8 items-center gap-6 border-b border-line-light" style={{ opacity: 1 - r * 0.06 }}>
            <span className="flex items-center gap-2" style={{ width: "28%" }}>
              <span className="bone size-5 shrink-0 rounded-full" />
              <span className="bone h-2.5" style={{ width: `${55 + ((r * 13) % 35)}%` }} />
            </span>
            {[16, 14, 12, 10].map((w, i) => (
              <span key={i} className="bone h-2.5" style={{ width: `${w - ((r + i) % 3) * 2}%` }} />
            ))}
          </div>
        ))}
      </div>
    );
  if (shape === "record")
    return (
      <div className="px-(--gutter) py-5" role="status" aria-label="Loading">
        <div className="mb-6 flex items-center gap-3">
          <span className="bone size-10 shrink-0 rounded-full" />
          <span className="space-y-2">
            <span className="bone block h-3.5 w-48" />
            <span className="bone block h-2.5 w-28" />
          </span>
        </div>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-4">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex items-center gap-4">
                <span className="bone h-2.5 w-24" />
                <span className="bone h-2.5" style={{ width: `${30 + ((i * 11) % 30)}%` }} />
              </div>
            ))}
          </div>
          <div className="space-y-5">
            <div className="flex gap-4 border-b border-line pb-3">
              {[14, 12, 16, 10, 10].map((w, i) => (
                <span key={i} className="bone h-2.5" style={{ width: `${w}%` }} />
              ))}
            </div>
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="space-y-2">
                <span className="bone block h-2.5 w-1/3" />
                <span className="bone block h-2.5 w-4/5" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );

  return (
    <div className="space-y-4 p-5" role="status" aria-label="Loading">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-3" style={{ opacity: 1 - i * 0.14 }}>
          <span className="bone size-7 shrink-0 rounded-full" />
          <span className="bone h-2.5" style={{ width: `${24 + ((i * 7) % 18)}%` }} />
          <span className="bone ml-[6%] h-2.5 w-[14%]" />
          <span className="bone ml-[4%] h-2.5 w-[10%]" />
        </div>
      ))}
    </div>
  );
}

const LOOK = {
  primary: { variant: "solid", color: "neutral" },
  ghost: { variant: "outline", color: "neutral" },
  plain: { variant: "ghost", color: "neutral" },
  danger: { variant: "solid", color: "danger" },
} as const;

/** Twenty's button. Primary is the one main action on a view, ghost is secondary, plain is tertiary. A Modal's Enter
 *  finds its primary by `data-kind`. Busy keeps the label, shows the loader and can't be pressed twice. */
export function Button({ variant = "primary", busy = false, children, className = "", disabled, type = "button", ...props }: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "color"> & { variant?: keyof typeof LOOK; busy?: boolean }) {
  return (
    <TwentyButton {...props} type={type} {...LOOK[variant]} disabled={disabled || busy} aria-busy={busy || undefined} data-kind={variant} className={className}>
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        {busy ? <Loader size={4} className="" /> : null}
        {children}
      </span>
    </TwentyButton>
  );
}

export type Tone = "gray" | "brand" | "violet" | "green" | "amber" | "red" | "turquoise" | "sky" | "pink" | "yellow";
// Tags: a step 3 fill with step 11 text, 6px corners, no frame.
const TONES: Record<Tone, { bg: string; dot: string }> = {
  gray: { bg: "bg-gray-soft text-ink", dot: "bg-[var(--gray-9)]" },
  brand: { bg: "bg-[var(--blue-3)] text-[var(--blue-11)]", dot: "bg-[var(--blue-9)]" },
  violet: { bg: "bg-violet-soft text-violet", dot: "bg-[var(--purple-9)]" },
  green: { bg: "bg-success-soft text-success", dot: "bg-[var(--green-9)]" },
  amber: { bg: "bg-warning-soft text-warning", dot: "bg-[var(--orange-9)]" },
  red: { bg: "bg-danger-soft text-danger", dot: "bg-[var(--red-9)]" },
  turquoise: { bg: "bg-turquoise-soft text-turquoise", dot: "bg-[var(--turquoise-9)]" },
  sky: { bg: "bg-sky-soft text-sky", dot: "bg-[var(--sky-9)]" },
  pink: { bg: "bg-pink-soft text-pink", dot: "bg-[var(--pink-9)]" },
  yellow: { bg: "bg-yellow-soft text-yellow", dot: "bg-[var(--yellow-9)]" },
};

const TAG = { gray: "gray", brand: "blue", violet: "purple", green: "green", amber: "orange", red: "red", turquoise: "turquoise", sky: "sky", pink: "pink", yellow: "yellow" } as const satisfies Record<Tone, string>;

/** The name of a tone's color scale: --green-3 is its fill, --green-9 the full color, --green-11 dark enough for text. */
export const hue = (tone: Tone) => TAG[tone];

/** A record's state: Twenty's tag. */
export function Badge({ children, tone = "gray" }: { children: React.ReactNode; tone?: Tone }) {
  return <Tag color={TAG[tone]}>{children}</Tag>;
}

export function Dot({ tone }: { tone: Tone }) {
  return <span className={`inline-block size-2 rounded-full ${TONES[tone].dot}`} />;
}

const AVATAR = [[12, "xs"], [14, "sm"], [16, "md"], [24, "lg"], [32, "xl"], [40, "xxl"]] as const;
const avatarSize = (px: number) => (AVATAR.find(([n]) => n >= px) ?? AVATAR[AVATAR.length - 1]!)[1];

/** Twenty's round avatar with the first letter, for people. */
export function Avatar({ label, size = 24 }: { label: string; size?: number }) {
  return <TwentyAvatar name={label} colorSeed={label} size={avatarSize(size)} shape="circle" />;
}

/** A client's square avatar with its first letter. */
export function CompanyLogo({ name, size = 24 }: { name: string; size?: number }) {
  return <TwentyAvatar name={name} colorSeed={name} size={avatarSize(size)} shape="square" />;
}

/** A company shown inline as a small chip: logo and name. */
export function CompanyChip({ name }: { name: string }) {
  return (
    <span className="inline-flex min-h-[22px] max-w-full items-center gap-1.5 text-[13px]">
      <CompanyLogo name={name} size={16} />
      <span className="min-w-0 wrap-anywhere">{name}</span>
    </span>
  );
}

export function Search({ value, onChange, placeholder, inputRef, onKeyDown, label, bare }: { value: string; onChange: (v: string) => void; placeholder: string; /** In a bar above a list, without its box. */ bare?: boolean; inputRef?: React.Ref<HTMLInputElement>; onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>; label?: string }) {
  return (
    <label className={`flex h-8 w-64 max-w-full items-center gap-2 rounded-md bg-panel px-2 text-muted transition-shadow focus-within:shadow-focus ${bare ? "" : "shadow-input"}`}>
      <SearchIcon size={14} />
      <input ref={inputRef} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} aria-label={label} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint" />
    </label>
  );
}

/** A page's tabs: a row of white chips, the open one solid black. Each tab is its own address. */
/** Arrow keys, Home and End move between a row of tabs or options, picking as they go (the ARIA tabs pattern). */
/** Arrow keys, Home and End inside one group of choices. */
export function arrowNav<T extends string>(e: React.KeyboardEvent, values: T[], value: T, onChange: (v: T) => void) {
  const at = values.indexOf(value);
  const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? at + 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? values.length - 1 : null;
  if (to === null || !values.length) return;
  e.preventDefault();
  const next = values[(to + values.length) % values.length]!;
  onChange(next);
  const box = e.currentTarget as HTMLElement;
  requestAnimationFrame(() => box.querySelector<HTMLElement>(`[data-v="${CSS.escape(next)}"]`)?.focus());
}

export function TabNav<T extends string>({ value, tabs, onChange, label, look = "chips" }: { value: T; tabs: { value: T; label: string; icon?: React.ReactNode; count?: number }[]; onChange: (v: T) => void; label: string; look?: "chips" | "line" }) {
  const nav = useRef<HTMLElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  // A count that comes or goes changes how wide its tab is.
  const sizes = tabs.map((t) => `${t.label}${t.count ?? ""}`).join();
  // The line look's underline slides to the picked tab instead of jumping (transform only).
  useLayoutEffect(() => {
    if (look !== "line") return;
    const place = () => {
      const el = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
      const b = bar.current;
      if (!b) return;
      if (!el) return void (b.style.opacity = "0");
      const left = el.offsetLeft + 10;
      const width = Math.max(0, el.offsetWidth - 20);
      b.style.transition = placed.current ? "transform var(--duration-normal) var(--ease-out), opacity var(--duration-fast)" : "none";
      b.style.opacity = "1";
      b.style.transform = `translate(${left}px, ${el.offsetTop + el.offsetHeight - 1}px) scaleX(${width})`;
      // On a phone the tabs are one line that slides, so the picked one is brought into view.
      const n = nav.current!;
      if (n.scrollWidth > n.clientWidth && (el.offsetLeft < n.scrollLeft || el.offsetLeft + el.offsetWidth > n.scrollLeft + n.clientWidth)) n.scrollLeft = el.offsetLeft - 48;
      placed.current = true;
    };
    place();
    const ro = new ResizeObserver(place);
    if (nav.current) ro.observe(nav.current);
    return () => ro.disconnect();
  }, [look, value, sizes]);
  const keys = (e: React.KeyboardEvent) => arrowNav(e, tabs.map((t) => t.value), value, onChange);

  // A record page's tabs: plain words on the bar's hairline, the picked one underlined in black.
  if (look === "line")
    return (
      <nav ref={nav} className="relative flex items-end gap-x-1 max-md:overflow-x-auto max-md:[scrollbar-width:none] md:flex-wrap" aria-label={label} onKeyDown={keys}>
        {tabs.map((t) => {
          const on = value === t.value;
          return (
            <button
              key={t.value}
              type="button"
              data-v={t.value}
              tabIndex={on ? 0 : -1}
              aria-current={on ? "page" : undefined}
              onClick={() => onChange(t.value)}
              className={`relative inline-flex min-h-10 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-md px-2.5 text-left text-[13px] font-medium transition-[color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.98] [&_svg]:size-4 ${on ? "text-ink" : "text-muted hover:text-ink"}`}
            >
              {t.icon}
              {t.label}
              {t.count != null ? <span className="text-[12px] font-normal text-faint tabular-nums">{t.count}</span> : null}
            </button>
          );
        })}
        <span ref={bar} aria-hidden className="pointer-events-none absolute top-0 left-0 h-0.5 w-px origin-left bg-signal opacity-0" />
      </nav>
    );
  return (
    <nav ref={nav} className="flex flex-wrap items-center gap-1.5 py-2.5" aria-label={label} onKeyDown={keys}>
      {tabs.map((t) => {
        const on = value === t.value;
        return (
          <button
            key={t.value}
            type="button"
            data-v={t.value}
            tabIndex={on ? 0 : -1}
            aria-current={on ? "page" : undefined}
            onClick={() => onChange(t.value)}
            className={`inline-flex min-h-7 items-center gap-1.5 rounded-md px-[9px] py-1 text-left text-[13px] transition-[background-color,box-shadow,color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.98] max-md:min-h-8 [&_svg]:size-4 ${on ? "bg-solid font-medium text-white [&_svg]:text-white" : "bg-panel text-nav shadow-chip hover:text-ink hover:shadow-pill-hover [&_svg]:text-faint"}`}
          >
            {t.icon}
            {t.label}
            {t.count != null ? <span className={`text-[12px] tabular-nums ${on ? "font-medium text-white opacity-70" : "font-normal text-faint"}`}>{t.count}</span> : null}
          </button>
        );
      })}
    </nav>
  );
}

/** A row of choices where one is picked: a soft gray track, the picked one raised and white. */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; icon?: React.ReactNode; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" onKeyDown={(e) => arrowNav(e, options.map((o) => o.value), value, onChange)} className="inline-flex min-h-8 max-w-full flex-wrap items-stretch gap-0.5 rounded-md bg-gray-soft p-[3px]">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            data-v={o.value}
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={`inline-flex min-h-[26px] items-center gap-1.5 rounded-sm px-2.5 py-0.5 text-left text-[12px] font-medium transition-[background-color,color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.96] max-md:min-h-8 [&_svg]:size-3.5 ${on ? "bg-panel text-ink shadow-chip" : "text-muted hover:text-ink"}`}
          >
            {o.icon}
            {o.label}
            {o.count != null ? <span className="tabular-nums opacity-60">{o.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** A table header cell with an icon, like Attio's attribute headers. */
export function Th({ icon, children, className = "", style, ...rest }: React.ThHTMLAttributes<HTMLTableCellElement> & { icon?: React.ReactNode; children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <th {...rest} style={style} className={`sticky top-0 z-10 h-8 border-r border-b border-line border-b-heading bg-panel px-2 text-left align-middle text-[13px] font-medium wrap-break-word text-ink last:border-r-0 [&.text-right>span]:justify-end ${className}`}>
      {/* A flex row, so every header's words sit on the same line whether or not it has an icon. */}
      <span className="flex min-h-5 items-center gap-1.5">
        {icon ? <span className="text-faint [&_svg]:size-4">{icon}</span> : null}
        {children}
      </span>
    </th>
  );
}

export function Td({ children, className = "", ...rest }: React.TdHTMLAttributes<HTMLTableCellElement> & { children: React.ReactNode; className?: string }) {
  return (
    <td {...rest} className={`h-8 border-r border-b border-line px-2 py-1 text-[13px] wrap-break-word last:border-r-0 ${className}`}>
      {children}
    </td>
  );
}

/** One number in a strip of key numbers, like the top of a record page. With `picked`, the number that filters the list now. */
export function Stat({ label, value, sub, tone, onClick, picked }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "red" | "green" | "amber"; onClick?: () => void; picked?: boolean }) {
  const color = tone === "red" ? "text-danger" : tone === "green" ? "text-success" : tone === "amber" ? "text-warning" : "";
  const body = (
    <>
      <p className="text-[12px] font-medium wrap-break-word text-muted">{label}</p>
      <div className={`mt-1 slab text-[29px] leading-[1.1] wrap-break-word max-md:text-[23px] tabular-nums ${color || "text-ink"}`}>{value}</div>
      {sub ? <p className={`mt-1 text-[11px] wrap-break-word ${tone === "red" ? "text-danger" : "text-muted"}`}>{sub}</p> : null}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={picked} className={`min-w-0 px-4 py-3 text-left transition-colors ${picked ? "bg-signal-pale shadow-[inset_0_0_0_1px_var(--color-signal)]" : "bg-panel hover:bg-hover"}`}>
      {body}
    </button>
  ) : (
    <div className="min-w-0 bg-panel px-4 py-3">{body}</div>
  );
}

/** A row of Stats with hairlines between them. */
export function StatStrip({ children, cols, className = "" }: { children: React.ReactNode; cols: 3 | 4 | 5 | 6; className?: string }) {
  const grid = { 3: "md:grid-cols-3", 4: "md:grid-cols-4", 5: "md:grid-cols-5", 6: "md:grid-cols-6" }[cols];
  return <div className={`grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-line shadow-card ${grid} ${className}`}>{children}</div>;
}

/** The key numbers on a screen, all one size. */
export const StatCards = StatStrip;

/** The round chip behind a row's kind icon (email, note, file). One gray for every kind: the icon says what it is. */
export const ICON_CHIP = "flex size-7 shrink-0 items-center justify-center rounded-round bg-panel text-muted shadow-chip";

/** A meeting's day as a small calendar page: the month on a soft green band over the day. Past days take gray. */
export function DateTile({ at, past = false, size = "md" }: { at: string | number | Date; past?: boolean; size?: "sm" | "md" }) {
  const d = new Date(at);
  const month = fmtParts(d, { month: "short" }).toUpperCase();
  const sm = size === "sm";
  return (
    <span className={`flex shrink-0 flex-col overflow-hidden rounded-md bg-panel text-center shadow-chip ${sm ? "w-7" : "w-10"}`} aria-hidden="true">
      <span className={`font-semibold tracking-[0.02em] ${sm ? "pt-px text-[8px] leading-[11px]" : "py-px text-[10px] leading-[14px]"} ${past ? "bg-hover text-muted" : "bg-signal-soft text-signal-ink"}`}>{month}</span>
      <span className={`font-semibold tracking-[-0.03em] text-nav tabular-nums ${sm ? "text-[12px] leading-[17px]" : "pb-1 pt-0.5 text-[16px] leading-[18px]"}`}>{d.getDate()}</span>
    </span>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded-xs bg-hover px-1 font-sans text-[11px] leading-none text-muted shadow-[inset_0_0_0_1px_var(--border-medium)]">{children}</kbd>;
}

/** Two columns for record pages: the story on one side, people and facts on the other. */
export const SPLIT = "grid gap-5 p-5 md:p-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]";

/** A button that is only an icon. The label shows as a tooltip on hover and keyboard focus, and is read by screen readers. */
export function IconButton({
  label,
  variant = "plain",
  tip = "bottom",
  align = "center",
  className = "",
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: "primary" | "ghost" | "plain"; tip?: "top" | "bottom"; align?: "center" | "start" | "end" }) {
  const look =
    variant === "primary"
      ? "bg-brand text-white shadow-primary hover:bg-brand-hover"
      : variant === "ghost"
        ? "bg-panel text-nav shadow-outline hover:text-ink hover:shadow-outline-hover"
        : "text-faint hover:bg-hover hover:text-nav";
  const ref = useRef<HTMLButtonElement>(null);
  const hover = useTip();
  const at = `${tip}${align === "center" ? "" : `-${align}`}` as "top" | "bottom" | "top-start" | "top-end" | "bottom-start" | "bottom-end";
  // Our tooltip handlers run first, then the caller's own.
  const on = (k: keyof typeof hover.handlers) => (e: never) => {
    (hover.handlers[k] as (e: unknown) => void)(e);
    (props[k] as ((e: unknown) => void) | undefined)?.(e);
  };
  return (
    <button
      type="button"
      {...props}
      ref={ref}
      onPointerEnter={on("onPointerEnter")}
      onPointerLeave={on("onPointerLeave")}
      onPointerDown={on("onPointerDown")}
      onFocus={on("onFocus")}
      onBlur={on("onBlur")}
      aria-label={label}
      className={`relative inline-flex size-8 shrink-0 items-center justify-center rounded-round transition-[background-color,color,box-shadow,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.94] disabled:cursor-not-allowed disabled:bg-transparent disabled:text-light disabled:shadow-none disabled:active:scale-100 [&_svg]:size-4 ${look} ${className}`}>
      {children}
      {hover.on && !props.disabled ? <Tip anchor={ref} text={label} placement={at} /> : null}
    </button>
  );
}

/** The one look for a text box: square corners, a thin line that deepens on hover, the green ring and halo on focus, red when aria-invalid. */
export const inputClass = "h-8 w-full rounded-md border border-transparent bg-panel px-2.5 text-[13px] shadow-input outline-none transition-shadow duration-[var(--duration-fast)] ease-[var(--ease-out)] placeholder:text-faint enabled:hover:not-focus:shadow-outline-hover focus:shadow-focus aria-invalid:shadow-error aria-invalid:focus:shadow-error disabled:cursor-not-allowed disabled:bg-canvas disabled:text-muted disabled:shadow-[0_0_0_1px_var(--border-medium)] max-md:text-[16px]";
export const areaClass = "w-full rounded-md border border-transparent bg-panel px-2.5 py-2 text-[13px] shadow-input outline-none transition-shadow duration-[var(--duration-fast)] ease-[var(--ease-out)] placeholder:text-faint enabled:hover:not-focus:shadow-outline-hover focus:shadow-focus aria-invalid:shadow-error aria-invalid:focus:shadow-error disabled:cursor-not-allowed disabled:bg-canvas disabled:text-muted disabled:shadow-[0_0_0_1px_var(--border-medium)] max-md:text-[16px]";

export function Input({ className = "", ...props }: React.ComponentProps<"input">) {
  return <input {...props} className={`${inputClass} ${className}`} />;
}

export function TextArea({ className = "", ...props }: React.ComponentProps<"textarea">) {
  return <textarea {...props} className={`${areaClass} ${className}`} />;
}

/** A label over its control. `aside` sits on the right of the label; `row` puts them side by side; `error` is one line under it. */
export function Field({ label, icon, aside, row = false, error, children }: { label: string; icon?: React.ReactNode; aside?: React.ReactNode; row?: boolean; error?: string; children: React.ReactNode }) {
  // One short line under the control when what was typed can't be used, so the problem sits where it is.
  const note = error ? (
    <p role="alert" className="rise text-[12px] wrap-break-word text-danger">
      {error}
    </p>
  ) : null;
  if (row)
    return (
      <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-[140px_1fr] sm:gap-3">
        <span className="text-[12px] text-muted">{label}</span>
        <div className="min-w-0 space-y-1">
          {children}
          {note}
        </div>
      </div>
    );
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] wrap-break-word text-muted [&_svg]:size-3.5 [&_svg]:text-faint">
          {icon} {label}
        </span>
        {aside}
      </div>
      {children}
      {note}
    </div>
  );
}

/** An on/off switch. */
export function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className={`group/sw relative h-5 w-9 shrink-0 rounded-full transition-colors duration-[var(--duration-instant)] ease-[var(--ease-out)] before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-[''] disabled:cursor-not-allowed disabled:opacity-60 ${on ? "bg-signal-strong" : "bg-line-strong"}`}>
      <span className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-chip transition-transform duration-[var(--duration-instant)] ease-[var(--ease-out)] group-enabled/sw:group-active/sw:scale-90 ${on ? "translate-x-4" : ""}`} />
    </button>
  );
}

/** A checkbox, one size and the green. It can show "some picked" with `indeterminate`. */
export function Checkbox({ checked, indeterminate = false, onChange, label, disabled, className = "" }: { checked: boolean; indeterminate?: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);
  const some = indeterminate && !checked;
  return (
    <span className={`relative inline-flex size-4 shrink-0 align-middle ${className}`}>
      <input
        ref={ref}
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        onClick={(e) => e.stopPropagation()}
        className={`peer size-4 cursor-pointer appearance-none rounded-xs bg-panel shadow-input transition-[background-color,box-shadow,transform] duration-[var(--duration-instant)] ease-[var(--ease-out)] enabled:hover:shadow-outline-hover enabled:active:scale-[0.9] disabled:cursor-not-allowed disabled:opacity-50 ${checked || some ? "!bg-signal-strong !shadow-none" : ""}`}
      />
      {/* A bigger target than the 16px box, for touch. */}
      <span aria-hidden className="pointer-events-none absolute -inset-2" />
      {checked ? (
        <svg key="on" aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" className="draw-check pointer-events-none absolute inset-0 size-4 p-[2px] text-white">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : some ? (
        <span aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 h-0.5 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
      ) : null}
    </span>
  );
}

/** Copies text, then shows a check for a moment. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <IconButton label={done ? "Copied" : label} onClick={() => void navigator.clipboard.writeText(text).then(() => setDone(true))}>
      {done ? <Check size={15} className="draw-check text-signal" /> : <Copy size={15} />}
      <span role="status" className="sr-only">
        {done ? "Copied" : ""}
      </span>
    </IconButton>
  );
}

/** An email or web address that breaks at its own marks when it has to, never in the middle of a word. */
export const Soft = ({ text }: { text: string }) => text.split(/(?<=[@./])/).map((p, i) => <Fragment key={i}>{i ? <wbr /> : null}{p}</Fragment>);
