"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Floating } from "./Floating";
import { Check, ChevronsUpDown } from "./Icons";

/** `hint` shows on the right of the menu row (a count); `dot` is a status color drawn before the label. */
export type Option<T extends string | number> = { value: T; label: string; hint?: string; dot?: string };

/** The picker's look among text boxes in a form: the same box as theirs. */
export const selectField = "h-8 w-full rounded-md bg-panel px-2.5 shadow-input transition-shadow duration-[var(--duration-fast)] enabled:hover:shadow-outline-hover";

/** A trigger's fixed height becomes its least height, so a long choice wraps onto another line instead of spilling out. */
const grow = (cls: string) => cls.replace(/(^|\s)(!?)h-(\d+(\.\d+)?|\[[^\]]+\])(?=\s|$)/g, "$1$2min-h-$3");

/** The list's tallest, before it scrolls; Page Up and Page Down move about this far. */
const TALL = 280;
const ROW = 32;
/** Typed letters within this long of each other spell one word to jump to. */
const TYPEAHEAD = 500;

/**
 * The app's own dropdown, so menus look the same on every computer. The list opens on the floating layer above the
 * page (it flips above when there's no room below, and tables and scrolling panels never cut it off). Focus stays on
 * the button: Up and Down, Home and End, Page Up and Page Down move the highlight, typing jumps to a match, Enter or
 * Space picks, Escape and Tab close.
 */
export function Select<T extends string | number>({
  value,
  options,
  onChange,
  className = "",
  ariaLabel,
  placeholder = "Choose…",
  autoOpen = false,
  onClose,
  disabled = false,
  lead,
}: {
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  className?: string;
  ariaLabel?: string;
  placeholder?: string;
  autoOpen?: boolean;
  onClose?: () => void;
  disabled?: boolean;
  /** A gray word before the value in the button, for filters: "Status All". */
  lead?: string;
}) {
  const [open, setOpen] = useState(autoOpen);
  const [active, setActive] = useState(() => Math.max(0, options.findIndex((o) => o.value === value)));
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (i: number) => `${id}-o${i}`;
  const current = options.find((o) => o.value === value);
  const at = Math.min(active, Math.max(0, options.length - 1));

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const close = (focus = true) => {
    setOpen(false);
    onClose?.();
    if (focus) button.current?.focus();
  };

  // The highlighted row stays in view as it moves, and once the list has its height on screen.
  useEffect(() => {
    if (!open) return;
    const reveal = () => {
      const box = menu.current;
      const row = box?.querySelector<HTMLElement>(`[data-i="${at}"]`);
      if (!box || !row) return;
      if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop - 4;
      else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight + 4;
    };
    reveal();
    const frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
  }, [open, at]);

  const pickAt = (i: number) => {
    const o = options[i];
    if (!o) return;
    close();
    if (o.value !== value) onChange(o.value);
  };

  /** The next row whose label starts with what was typed: the same letter again steps through the rows that start with it. */
  const typeahead = (key: string) => {
    const now = Date.now();
    const t = typed.current;
    t.text = now - t.at > TYPEAHEAD ? key : t.text + key;
    t.at = now;
    const want = t.text.toLowerCase();
    const same = [...want].every((c) => c === want[0]);
    const from = open ? at : Math.max(0, options.findIndex((o) => o.value === value));
    const n = options.length;
    // A new word starts at the highlighted row; the same letter again moves past it.
    const start = want.length === 1 || same ? 1 : 0;
    for (let k = start; k < n + start; k++) {
      const i = (from + k) % n;
      const label = options[i].label.toLowerCase();
      if (same ? label.startsWith(want[0]) : label.startsWith(want)) return i;
    }
    return -1;
  };

  const page = () => Math.max(1, Math.floor((menu.current?.clientHeight ?? TALL) / ROW) - 1);

  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && options.length ? optionId(at) : undefined}
        autoFocus={autoOpen}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          const letter = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key !== " " || (typed.current.text !== "" && Date.now() - typed.current.at <= TYPEAHEAD));
          if (letter) {
            e.preventDefault();
            const i = typeahead(e.key);
            if (!open) show();
            if (i >= 0) setActive(i);
            return;
          }
          if (!open) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              show();
            }
            return;
          }
          const last = options.length - 1;
          const move = (i: number) => {
            e.preventDefault();
            setActive(Math.max(0, Math.min(last, i)));
          };
          if (e.key === "Escape" || e.key === "Tab") {
            // The picker takes Escape, so a dialog or menu under it stays open.
            if (e.key === "Escape") e.preventDefault();
            close(e.key === "Escape");
          } else if (e.key === "ArrowDown") move(at + 1);
          else if (e.key === "ArrowUp") move(at - 1);
          else if (e.key === "Home") move(0);
          else if (e.key === "End") move(last);
          else if (e.key === "PageDown") move(at + page());
          else if (e.key === "PageUp") move(at - page());
          else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pickAt(at);
          }
        }}
        className={`inline-flex items-center justify-between gap-2 py-1 text-left disabled:cursor-not-allowed disabled:text-light ${grow(className)}`}
      >
        <span className={`min-w-0 wrap-anywhere ${current ? "" : "text-faint"}`}>
          {lead ? <span className="mr-1.5 font-normal text-muted">{lead}</span> : null}
          {current?.label ?? placeholder}
        </span>
        <ChevronsUpDown size={13} className="shrink-0 text-faint" />
      </button>
      {open ? (
        <Floating anchor={button} matchWidth={160} maxHeight={TALL} onClose={() => close(false)} role="listbox" id={listId} aria-label={ariaLabel} innerRef={menu} className="rounded-lg bg-panel p-1 text-[13px] shadow-pop">
          {options.map((o, i) => (
            <div
              key={String(o.value)}
              id={optionId(i)}
              data-i={i}
              role="option"
              aria-selected={o.value === value}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickAt(i)}
              className={`flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 ${i === at ? "bg-hover" : ""}`}
            >
              {o.dot ? <span className="size-2 shrink-0" style={{ background: o.dot }} /> : null}
              <span className="min-w-0 flex-1 wrap-break-word">{o.label}</span>
              {o.hint ? <span className="text-[11px] text-faint tabular-nums">{o.hint}</span> : null}
              {o.value === value ? <Check size={13} className="shrink-0 text-signal" /> : <span className="w-[13px] shrink-0" />}
            </div>
          ))}
        </Floating>
      ) : null}
    </>
  );
}
