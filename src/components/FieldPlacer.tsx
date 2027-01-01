"use client";

import { useRef, useState } from "react";
import { Building, Calendar, CalendarCheck, Dollar, FileIcon, Hourglass, Receipt, Repeat, Signature, Tag, TickBox, Trash, TypeIcon, User, Users, CalendarDays, CalendarSync } from "./Icons";
import { PdfPages } from "./PdfPages";
import { Select } from "./Select";
import { Button, Checkbox, Field, Input, Section } from "./ui";
import { clamp, KINDS, MOST_FIELDS, PALETTE, typed, type Kind, type PageSize, type Placed, type Who } from "@/lib/contracts/place";

const ICON: Record<Kind, React.ReactNode> = { signature: <Signature />, initials: <TypeIcon />, date: <Calendar />, name: <User />, title: <Tag />, company: <Building />, text: <TypeIcon />, checkbox: <TickBox />, number: <FileIcon />, monthly: <Repeat />, quarterly: <CalendarDays />, yearly: <CalendarSync />, once: <Receipt />, start: <CalendarCheck />, term: <Hourglass /> };
const WHO: Record<Who, { icon: React.ReactNode; color: string }> = { client: { icon: <User />, color: "#2563eb" }, second: { icon: <Users />, color: "#c2410c" }, agency: { icon: <Building />, color: "#7c3aed" }, quote: { icon: <Dollar />, color: "#0f766e" } };

/** A contract's pages with its fields on them: add one from the list, drag it into place, pull its corner to size it. */
export function FieldPlacer({ id, load, pages, fields, sides = Object.keys(PALETTE) as Who[], head, onChange }: { id: string; load: () => Promise<string | null>; pages: PageSize[]; fields: Placed[]; /** Whose fields can be added. Ones already there always show. */ sides?: Who[]; /** Above the fields. */ head?: React.ReactNode; onChange: (f: Placed[]) => void }) {
  const [on, setOn] = useState<string | null>(null);
  const view = useRef<HTMLDivElement>(null);
  const picked = fields.find((f) => f.id === on);
  const patch = (fid: string, part: Partial<Placed>) => onChange(fields.map((f) => (f.id === fid ? { ...f, ...part } : f)));
  const remove = (fid: string) => {
    onChange(fields.filter((f) => f.id !== fid));
    setOn(null);
  };
  /** Lands in the middle of what's on screen, on the page that shows most. */
  function add(kind: Kind, who: Who) {
    const box = view.current!;
    const area = box.getBoundingClientRect();
    const [top, bottom] = [Math.max(0, area.top), Math.min(window.innerHeight, area.bottom)];
    const best = [...box.querySelectorAll<HTMLElement>("[data-page]")].map((el) => ({ el, r: el.getBoundingClientRect() })).map((x) => ({ ...x, seen: Math.min(bottom, x.r.bottom) - Math.max(top, x.r.top) })).sort((a, b) => b.seen - a.seen)[0];
    if (!best) return;
    const page = Number(best.el.dataset.page);
    const size = pages[page - 1]!;
    const scale = best.r.width / size.width;
    const mid = (Math.max(top, best.r.top) + Math.min(bottom, best.r.bottom)) / 2 - best.r.top;
    const { w, h } = KINDS[kind];
    const f: Placed = { id: crypto.randomUUID().slice(0, 8), page, kind, who, required: kind !== "checkbox", label: "", ...clamp({ x: (size.width - w) / 2, y: mid / scale - h / 2, w, h }, size) };
    // A new one never covers the last one.
    while (fields.some((o) => o.page === page && Math.abs(o.x - f.x) < 6 && Math.abs(o.y - f.y) < 6) && f.y + h + 24 < size.height) f.y += h + 6;
    onChange([...fields, f]);
    setOn(f.id);
  }
  const drag = (f: Placed, scale: number, resize: boolean) => (e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setOn(f.id);
    const el = e.currentTarget;
    el.focus();
    el.setPointerCapture(e.pointerId);
    const [x0, y0] = [e.clientX, e.clientY];
    const go = (m: PointerEvent) => {
      const [dx, dy] = [(m.clientX - x0) / scale, (m.clientY - y0) / scale];
      patch(f.id, clamp(resize ? { x: f.x, y: f.y, w: Math.min(f.w + dx, pages[f.page - 1]!.width - f.x), h: Math.min(f.h + dy, pages[f.page - 1]!.height - f.y) } : { x: f.x + dx, y: f.y + dy, w: f.w, h: f.h }, pages[f.page - 1]!));
    };
    const end = () => {
      el.removeEventListener("pointermove", go);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", go);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };
  const keys = (f: Placed) => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (by) {
      e.preventDefault();
      patch(f.id, clamp({ ...f, x: f.x + by[0]!, y: f.y + by[1]! }, pages[f.page - 1]!));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove(f.id);
    }
  };
  return (
    <div className={`lg:grid lg:h-full ${head ? "lg:grid-cols-[440px_minmax(0,1fr)]" : "lg:grid-cols-[320px_minmax(0,1fr)]"}`}>
      <div className="min-h-0 space-y-6 overflow-y-auto px-(--gutter) py-6">
        {head}
        {picked ? (
          <Section icon={ICON[picked.kind]} label={KINDS[picked.kind].label}>
            <div className="mt-2 space-y-3">
              {picked.who !== "quote" ? (
                <Field icon={<Users />} label="Signed by">
                  <Select className="w-full" ariaLabel="Signed by" value={picked.who} onChange={(who) => patch(picked.id, { who: who as Who })} options={(["client", "second", "agency"] as const).filter((w) => PALETTE[w].kinds.includes(picked.kind)).map((w) => ({ value: w, label: PALETTE[w].label }))} />
                </Field>
              ) : null}
              {typed(picked) ? (
                <>
                  <Field icon={<Tag />} label="Label">
                    <Input aria-label="Label" maxLength={200} placeholder={KINDS[picked.kind].label} value={picked.label} onChange={(e) => patch(picked.id, { label: e.target.value })} />
                  </Field>
                  <label className="flex cursor-pointer items-center gap-2">
                    <Checkbox checked={picked.required} onChange={(required) => patch(picked.id, { required })} /> Required
                  </label>
                </>
              ) : null}
              <Button variant="ghost" onClick={() => remove(picked.id)}>
                <Trash size={14} /> Delete field
              </Button>
            </div>
          </Section>
        ) : null}
        {(Object.keys(PALETTE) as Who[]).filter((who) => sides.includes(who) || fields.some((f) => f.who === who)).map((who) => (
          <Section key={who} icon={<span style={{ color: WHO[who].color }}>{WHO[who].icon}</span>} label={`${PALETTE[who].label} fields`} count={fields.filter((f) => f.who === who).length}>
            <div className="mt-1 grid grid-cols-2 gap-1">
              {PALETTE[who].kinds.map((k) => (
                <button key={k} type="button" disabled={fields.length >= MOST_FIELDS} aria-label={`Add ${PALETTE[who].label.toLowerCase()} ${KINDS[k].label.toLowerCase()}`} onClick={() => add(k, who)} className="flex min-h-8 items-center gap-2 rounded-md px-2 text-left hover:bg-hover [&_svg]:size-4 [&_svg]:text-faint">
                  {ICON[k]} {KINDS[k].label}
                </button>
              ))}
            </div>
          </Section>
        ))}
      </div>
      <div ref={view} onPointerDown={() => setOn(null)} className="min-h-0 overflow-y-auto border-line bg-canvas p-4 md:p-8 lg:border-l">
        <div className="mx-auto max-w-[760px]">
          <PdfPages
            id={id}
            load={load}
            sizes={pages}
            overlay={(page, scale) =>
              fields.filter((f) => f.page === page).map((f) => {
                const c = WHO[f.who].color;
                return (
                  <div
                    key={f.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${PALETTE[f.who].label} ${KINDS[f.kind].label.toLowerCase()}, page ${page}`}
                    aria-pressed={f.id === on}
                    onPointerDown={drag(f, scale, false)}
                    onFocus={() => setOn(f.id)}
                    onKeyDown={keys(f)}
                    className="absolute flex cursor-move touch-none items-center gap-1 rounded-[3px] border px-1 leading-none outline-none select-none"
                    style={{ left: f.x * scale, top: f.y * scale, width: f.w * scale, height: f.h * scale, borderColor: c, color: c, background: `color-mix(in srgb, ${c} ${f.id === on ? 22 : 10}%, transparent)`, boxShadow: f.id === on ? `0 0 0 1.5px ${c}` : undefined, fontSize: Math.min(11, f.h * scale * 0.6) }}
                  >
                    <span className="min-w-0 overflow-hidden whitespace-nowrap">{f.kind === "checkbox" ? "" : f.label || KINDS[f.kind].label}</span>
                    {f.id === on ? <span aria-hidden onPointerDown={drag(f, scale, true)} className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize touch-none rounded-full border-2 bg-white" style={{ borderColor: c }} /> : null}
                  </div>
                );
              })
            }
          />
        </div>
      </div>
    </div>
  );
}
