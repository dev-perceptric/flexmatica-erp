"use client";

import { useRef, useState } from "react";
import { Floating } from "./Floating";
import { ChevronRight, Plus } from "./Icons";
import type { RecordKind } from "./Records";
import { Button, Avatar, CompanyLogo, IconButton } from "./ui";

// Pieces of the record page and panel: folding field groups, short lists of related records and the ⋯ menu.

const FOLD_KEY = "flexmatica:record-folds";
const readFolds = (): string[] => {
  try {
    return JSON.parse(window.localStorage.getItem(FOLD_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};

/** A titled group of fields that folds. Which groups are folded is kept in this browser. */
export function FieldGroup({ id, title, count, children, action }: { id: string; title: string; count?: number; children: React.ReactNode; action?: React.ReactNode }) {
  const [folded, setFolded] = useState(() => (typeof window === "undefined" ? false : readFolds().includes(id)));
  const toggle = () => {
    const next = !folded;
    setFolded(next);
    try {
      const all = new Set(readFolds());
      if (next) all.add(id);
      else all.delete(id);
      window.localStorage.setItem(FOLD_KEY, JSON.stringify([...all]));
    } catch {}
  };
  return (
    <section className="border-t border-line-light px-2 py-1.5 first:border-t-0">
      <div className="flex items-center">
        <button type="button" onClick={toggle} aria-expanded={!folded} className="flex min-h-[30px] flex-1 items-center gap-1.5 rounded-md px-2 text-left label-mono hover:bg-hover hover:text-ink">
          <ChevronRight size={12} className={`shrink-0 transition-transform duration-[var(--duration-fast)] ${folded ? "" : "rotate-90"}`} />
          <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
          {count != null ? <span className="text-[12px] font-normal text-faint tabular-nums">{count}</span> : null}
        </button>
        {action}
      </div>
      {folded ? null : <div className="pb-1">{children}</div>}
    </section>
  );
}

/** A group's empty fields, folded behind one quiet "N empty fields" line that opens them. */
export function EmptyFields({ count, children }: { count: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!count) return null;
  return (
    <>
      {open ? children : null}
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-[30px] w-full items-center gap-1.5 rounded-md px-2 text-left text-[12px] text-faint hover:bg-hover hover:text-ink">
        <ChevronRight size={12} className={`shrink-0 transition-transform duration-[var(--duration-fast)] ${open ? "rotate-90" : ""}`} />
        {open ? "Hide empty fields" : `${count} empty ${count === 1 ? "field" : "fields"}`}
      </button>
    </>
  );
}

export type RelatedRow = { id: string; type: RecordKind; name: string; sub?: string | null; tag?: React.ReactNode };

/** A short list of related records, like a client's people, ending with a row that adds one. */
export function RelatedList({ title, rows, onOpen, add }: { title: string; rows: RelatedRow[]; onOpen: (type: RecordKind, id: string) => void; add?: { label: string; run: () => void } }) {
  const [all, setAll] = useState(false);
  if (!rows.length && !add) return null;
  const shown = all ? rows : rows.slice(0, 5);
  return (
    <FieldGroup id={`related:${title}`} title={title} count={rows.length || undefined}>
      <ul>
        {shown.map((r) => (
          <li key={`${r.type}:${r.id}:${r.name}`}>
            <button type="button" onClick={() => onOpen(r.type, r.id)} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-hover">
              {r.type === "person" ? <Avatar label={r.name} size={24} /> : <CompanyLogo name={r.name} size={24} />}
              <span className="min-w-0 flex-1">
                <span className="block wrap-anywhere text-[13px] font-medium">{r.name}</span>
                {r.sub ? <span className="block wrap-anywhere text-[12px] text-faint">{r.sub}</span> : null}
              </span>
              {r.tag}
            </button>
          </li>
        ))}
      </ul>
      {rows.length > 5 ? (
        <button type="button" onClick={() => setAll(!all)} className="mt-0.5 rounded-md px-2 py-1 text-[12px] font-medium text-muted hover:bg-hover hover:text-ink">
          {all ? "Show less" : `Show all ${rows.length}`}
        </button>
      ) : null}
      {add ? (
        <button type="button" onClick={add.run} className="flex min-h-[30px] w-full items-center gap-1.5 rounded-md px-2 text-left text-[13px] font-medium text-muted hover:bg-hover hover:text-ink">
          <Plus size={14} /> {add.label}
        </button>
      ) : null}
    </FieldGroup>
  );
}

/** A small menu under a button. Closes on a click outside or Escape. */
/** With `face` it opens from a full button that says what it does. */
export function Menu({ label, icon, items, face = false }: { label: string; icon: React.ReactNode; face?: boolean; items: { label: string; icon?: React.ReactNode; danger?: boolean; onClick: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className="relative">
      {face ? (
        <Button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          {icon} {label}
        </Button>
      ) : (
        <IconButton label={label} align="end" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          {icon}
        </IconButton>
      )}
      {open ? (
        <Floating anchor={ref} placement="bottom-end" onClose={() => setOpen(false)} role="menu" aria-label={label} className="w-48 rounded-lg bg-panel p-1 shadow-pop">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
              className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-hover ${it.danger ? "text-danger" : ""}`}
            >
              <span className={it.danger ? "" : "text-faint"}>{it.icon}</span>
              {it.label}
            </button>
          ))}
        </Floating>
      ) : null}
    </div>
  );
}
