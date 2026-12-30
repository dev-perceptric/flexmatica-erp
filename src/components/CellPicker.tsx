"use client";

import { useEffect, useRef, useState } from "react";
import { addDays, dayOf, isoDay, monthGrid, parseDay } from "@/lib/calendarGrid";
import { dayFirst, firstDayOfWeek, fmtParts, weekdayNames } from "@/lib/format";
import { Floating } from "./Floating";
import { Check, ChevronRight, Minus, Plus, SearchIcon, X } from "./Icons";

// The menus that open from a table cell while it's edited: a list of choices (one or several) and a calendar. They
// open on the floating layer, under the cell and at least as wide as it, with a search line on top. Arrows move,
// Enter picks, Escape closes, Tab moves on to the next cell. Clear is an action at the bottom, never an "Empty" choice.

/** A menu's box and its rows, shared so every menu has the same corners, padding and height. */
export const MENU = "w-max max-w-[min(22.5rem,calc(100vw-16px))] rounded-lg bg-panel p-1 text-[13px] text-ink shadow-pop";
export const MENU_ROW = "flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] text-ink active:bg-pressed";
export const SEARCH = "-mx-1 -mt-1 mb-1 flex min-h-[34px] flex-wrap items-center gap-1 border-b border-line px-2 py-1";
const SEP = <div aria-hidden className="-mx-1 my-1 h-px bg-line" />;
/** Cells are at least this wide when a menu opens from them. */
const LEAST = 240;
/** The calendar's width: the month and the quick days on one line each. */
const CALENDAR = 320;

/** Focuses the search line once the menu is placed: the floating layer stays hidden until then, and a hidden input can't take focus. */
export function useFocusSoon() {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);
  return input;
}

export type Choice = { value: string; label: string; look: React.ReactNode };

/**
 * Choices for a cell: one (picking closes it) or, with `multi`, several (it stays open, picked ones show as tags
 * in the search line, and Backspace on an empty line takes the last one off).
 */
export function ChoiceMenu({
  anchor,
  label,
  choices,
  picked,
  multi = false,
  placeholder = "Find",
  onPick,
  onAdd,
  onClear,
  onClose,
  onTab,
}: {
  anchor: React.RefObject<HTMLElement | null>;
  label: string;
  choices: Choice[];
  picked: string[];
  multi?: boolean;
  placeholder?: string;
  /** One: the new value. Several: the choice to tick or untick. */
  onPick: (value: string) => void;
  /** What was typed isn't a choice yet: offers to add it. */
  onAdd?: (text: string) => void;
  onClear?: () => void;
  onClose: () => void;
  onTab: (back: boolean) => void;
}) {
  const input = useFocusSoon();
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const list = choices.filter((c) => !needle || c.label.toLowerCase().includes(needle));
  const clear = onClear && picked.length > 0;
  const add = onAdd && needle && !choices.some((c) => c.label.toLowerCase() === needle) ? 1 : 0;
  const rows = list.length + add + (clear ? 1 : 0);
  const [hot, setHot] = useState(() => Math.max(0, multi ? 0 : choices.findIndex((c) => c.value === picked[0])));
  const at = Math.min(hot, rows - 1);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const pick = (i: number) => {
    if (i < list.length) {
      onPick(list[i]!.value);
      if (multi) setQ("");
    } else if (add && i === list.length) onAdd!(q.trim());
    else if (clear) onClear!();
  };
  const byValue = new Map(choices.map((c) => [c.value, c]));
  const row = (i: number, body: React.ReactNode, on: boolean | undefined, act: () => void) => (
    <div
      key={i}
      data-i={i}
      role="option"
      aria-selected={on ?? false}
      onMouseMove={() => i !== at && setHot(i)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={act}
      className={`${MENU_ROW} cursor-pointer ${i === at ? "bg-hover" : ""}`}
    >
      {body}
    </div>
  );
  return (
    <Floating anchor={anchor} matchWidth={LEAST} onClose={onClose} role="dialog" aria-label={label} innerRef={box} className={MENU}>
      <label className={SEARCH}>
        <SearchIcon size={14} className="shrink-0 text-faint" />
        {multi
          ? picked.map((v) => (
              <span key={v} className="inline-flex max-w-full items-center gap-0.5">
                {byValue.get(v)?.look ?? v}
                <button type="button" tabIndex={-1} aria-label={`Remove ${byValue.get(v)?.label ?? v}`} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(v)} className="inline-flex size-4 items-center justify-center rounded-xs text-faint hover:bg-hover hover:text-ink">
                  <X size={11} />
                </button>
              </span>
            ))
          : null}
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setHot(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (rows) setHot((at + (e.key === "ArrowDown" ? 1 : rows - 1)) % rows);
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (rows) pick(at);
            } else if (e.key === "Tab") {
              e.preventDefault();
              onTab(e.shiftKey);
            } else if (e.key === "Backspace" && multi && !q && picked.length) {
              e.preventDefault();
              onPick(picked[picked.length - 1]!);
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className="min-w-20 flex-1 bg-transparent py-0.5 text-[13px] text-ink outline-none placeholder:text-faint"
        />
      </label>
      <div role="listbox" aria-label={label} aria-multiselectable={multi || undefined} className="flex max-h-64 flex-col gap-px overflow-y-auto">
        {list.map((c, i) =>
          row(
            i,
            <>
              <span className="flex min-w-0 flex-1 items-center">{c.look}</span>
              <Check size={14} className={`ml-2 shrink-0 text-signal ${picked.includes(c.value) ? "" : "invisible"}`} />
            </>,
            picked.includes(c.value),
            () => pick(i),
          ),
        )}
        {add ? row(list.length, <><Plus size={14} className="shrink-0 text-faint" /><span className="min-w-0 wrap-anywhere">Add “{q.trim()}”</span></>, undefined, () => pick(list.length)) : !list.length ? <p className="px-2 py-1.5 text-faint">{choices.length ? "No matches" : "No choices"}</p> : null}
      </div>
      {clear ? (
        <>
          {SEP}
          {row(list.length + add, <><Minus size={14} className="shrink-0 text-faint" />{multi ? "Clear all" : "Clear"}</>, undefined, () => pick(list.length + add))}
        </>
      ) : null}
    </Floating>
  );
}

const QUICK = [
  { label: "Today", days: 0 },
  { label: "Tomorrow", days: 1 },
  { label: "In a week", days: 7 },
  { label: "In 2 weeks", days: 14 },
];

/** A calendar for a date cell: a month with today outlined and the picked day in green, quick days, and Clear. Typing a day in the search line works too. */
export function DateMenu({ anchor, label, value, onPick, onClose, onTab }: { anchor: React.RefObject<HTMLElement | null>; label: string; value: string | null; onPick: (day: string | null) => void; onClose: () => void; onTab: (back: boolean) => void }) {
  const today = new Date();
  const picked = dayOf(value);
  const input = useFocusSoon();
  const [hot, setHot] = useState<Date>(() => picked ?? addDays(today, 0));
  const [month, setMonth] = useState(() => ({ y: hot.getFullYear(), m: hot.getMonth() }));
  const [q, setQ] = useState("");
  const [bad, setBad] = useState(false);
  const typed = q.trim() ? parseDay(q, today, dayFirst()) : null;
  const moveHot = (d: Date) => {
    setHot(d);
    setMonth({ y: d.getFullYear(), m: d.getMonth() });
  };
  const shift = (n: number) => setMonth(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));
  const day = "flex size-8 items-center justify-center rounded-md text-[13px] tabular-nums";
  return (
    <Floating anchor={anchor} matchWidth={CALENDAR} onClose={onClose} role="dialog" aria-label={label} className={MENU}>
      <label className={SEARCH}>
        <SearchIcon size={14} className="shrink-0 text-faint" />
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setBad(false);
            const d = dayOf(parseDay(e.target.value, today, dayFirst()));
            if (d) moveHot(d);
          }}
          onKeyDown={(e) => {
            const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
            if (step && !q) {
              e.preventDefault();
              moveHot(addDays(hot, step));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (!q.trim()) onPick(isoDay(hot));
              else if (typed) onPick(typed);
              else setBad(true);
            } else if (e.key === "Tab") {
              e.preventDefault();
              onTab(e.shiftKey);
            }
          }}
          placeholder="Type a date"
          aria-label="Type a date"
          aria-invalid={bad || undefined}
          className={`min-w-20 flex-1 bg-transparent py-0.5 text-[13px] outline-none placeholder:text-faint ${bad ? "text-danger" : "text-ink"}`}
        />
      </label>
      <div className="px-1">
        <div className="flex items-center justify-between pb-1.5">
          <button type="button" tabIndex={-1} aria-label="Previous month" onMouseDown={(e) => e.preventDefault()} onClick={() => shift(-1)} className="inline-flex size-7 items-center justify-center rounded-md text-faint hover:bg-hover hover:text-ink">
            <ChevronRight size={15} className="rotate-180" />
          </button>
          <span className="font-medium">{fmtParts(new Date(month.y, month.m, 1, 12), { month: "long", year: "numeric" })}</span>
          <button type="button" tabIndex={-1} aria-label="Next month" onMouseDown={(e) => e.preventDefault()} onClick={() => shift(1)} className="inline-flex size-7 items-center justify-center rounded-md text-faint hover:bg-hover hover:text-ink">
            <ChevronRight size={15} />
          </button>
        </div>
        <div className="grid grid-cols-[repeat(7,2rem)] justify-center gap-0.5">
          {weekdayNames("min").map((w) => (
            <span key={w} aria-hidden className="flex h-6 items-center justify-center text-[11px] text-faint">
              {w}
            </span>
          ))}
          {monthGrid(month.y, month.m, firstDayOfWeek())
            .flat()
            .map((d) => {
              const iso = isoDay(d);
              const on = picked && iso === isoDay(picked);
              const now = iso === isoDay(today);
              const isHot = iso === isoDay(hot);
              const out = d.getMonth() !== month.m;
              return (
                <button
                  key={iso}
                  type="button"
                  tabIndex={-1}
                  aria-label={fmtParts(d, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                  aria-pressed={Boolean(on)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPick(iso)}
                  className={`${day} ${on ? "bg-signal font-medium text-white" : `${isHot ? "bg-hover" : ""} hover:bg-hover ${out ? "text-light" : ""} ${now ? "shadow-[inset_0_0_0_1px_var(--color-line-strong)]" : ""}`}`}
                >
                  {d.getDate()}
                </button>
              );
            })}
        </div>
        <div className="flex flex-wrap gap-1 pt-2 pb-1">
          {QUICK.map((x) => (
            <button key={x.label} type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(isoDay(addDays(today, x.days)))} className="inline-flex min-h-[26px] items-center rounded-full px-2.5 text-[12px] text-nav shadow-chip hover:bg-hover hover:text-ink">
              {x.label}
            </button>
          ))}
        </div>
      </div>
      {value ? (
        <>
          {SEP}
          <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(null)} className={`${MENU_ROW} hover:bg-hover`}>
            <Minus size={14} className="shrink-0 text-faint" />
            Clear
          </button>
        </>
      ) : null}
    </Floating>
  );
}
