"use client";

import { useEffect, useRef, useState } from "react";
import { FloatingHere } from "./Floating";
import { ArrowDown, ArrowUp, ChartColumn, ChevronDown, Copy, Dollar, FileIcon, Picture as ImageIcon, LayoutGrid, ListOrdered, Message, Milestone, Package, Plus, Presentation, Trash, Trending, TypeIcon, Upload, Users, X } from "./Icons";
import { SlideView, pictureUrl, type Deck } from "./Slides";
import { Select } from "./Select";
import { areaClass, Badge, Button, Field, IconButton, Input, inputClass, TextArea, useApp } from "./ui";
import { notify } from "./Undo";
import { savePicture } from "@/lib/picture";
import { plainError } from "@/lib/retry";
import { copySlides, hasContent, LAYOUT, LAYOUTS, MOST_SLIDES, newItem, newSlide, shownSlides, type Item, type Layout, type Slide } from "@/lib/proposal";
import type { Line } from "@/lib/quotes";

export const ICON: Record<Layout, React.ReactNode> = { cover: <Presentation />, text: <TypeIcon />, picture: <ImageIcon />, services: <Package />, pricing: <Dollar />, chart: <Trending />, cards: <LayoutGrid />, steps: <ListOrdered />, timeline: <Milestone />, numbers: <ChartColumn />, quote: <Message />, team: <Users /> };

/** The slides as a list, with the open one's words under its name. */
export function ProposalEditor({ slides, lines, open, setOpen, onChange }: { slides: Slide[]; lines: Line[]; open: string | null; setOpen: (id: string | null) => void; onChange: (s: Slide[]) => void }) {
  const patch = (id: string, part: Partial<Slide>) => onChange(slides.map((s) => (s.id === id ? { ...s, ...part } : s)));
  const move = (i: number, by: number) => {
    const next = [...slides];
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s!);
    onChange(next);
  };
  return (
    <div>
      <ul aria-label="Slides" className="divide-y divide-line-light">
        {slides.map((s, i) => {
          const on = s.id === open;
          const name = s.heading.trim() || LAYOUT[s.layout].label;
          return (
            <li key={s.id} className="py-1">
              <div className="group flex min-h-9 items-center gap-1">
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : s.id)} className={`flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-hover [&_svg]:size-4 ${on ? "font-medium" : ""}`}>
                  <span className="text-faint">{ICON[s.layout]}</span>
                  <span className="min-w-0 flex-1 wrap-anywhere">{name}</span>
                  {hasContent(s, lines) ? null : <Badge>Empty</Badge>}
                  <span className={`text-faint transition-transform duration-[var(--duration-fast)] ${on ? "rotate-180" : ""}`}><ChevronDown /></span>
                </button>
                <IconButton label={`Move ${name} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={14} /></IconButton>
                <IconButton label={`Move ${name} down`} disabled={i === slides.length - 1} align="end" onClick={() => move(i, 1)}><ArrowDown size={14} /></IconButton>
              </div>
              {on ? (
                <div className="space-y-4 px-2 pt-2 pb-5">
                  <SlideFields s={s} patch={(part) => patch(s.id, part)} />
                  <div className="flex flex-wrap gap-1.5">
                    <Button variant="ghost" disabled={slides.length >= MOST_SLIDES} onClick={() => { const [c] = copySlides([s]); onChange(slides.toSpliced(i + 1, 0, c!)); setOpen(c!.id); }}>
                      <Copy size={14} /> Duplicate slide
                    </Button>
                    <Button variant="ghost" onClick={() => { onChange(slides.filter((x) => x.id !== s.id)); setOpen(null); }}>
                      <Trash size={14} /> Delete slide
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <AddSlide disabled={slides.length >= MOST_SLIDES} onAdd={(layout) => { const s = newSlide(layout); onChange([...slides, s]); setOpen(s.id); }} />
    </div>
  );
}

function AddSlide({ disabled, onAdd }: { disabled: boolean; onAdd: (l: Layout) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative mt-2 inline-block">
      <Button variant="plain" disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Plus size={14} /> Add slide
      </Button>
      {open ? (
        <FloatingHere placement="bottom-start" onClose={() => setOpen(false)} role="menu" aria-label="Slide layouts" className="grid w-80 grid-cols-2 gap-0.5 rounded-lg bg-panel p-1 shadow-pop">
          {LAYOUTS.map((l) => (
            <button key={l} type="button" role="menuitem" onClick={() => { setOpen(false); onAdd(l); }} className="flex min-h-8 items-center gap-2 rounded-md px-2 text-left hover:bg-hover [&_svg]:size-4 [&_svg]:text-faint">
              {ICON[l]} {LAYOUT[l].label}
            </button>
          ))}
        </FloatingHere>
      ) : null}
    </span>
  );
}

function SlideFields({ s, patch }: { s: Slide; patch: (p: Partial<Slide>) => void }) {
  const spec = LAYOUT[s.layout];
  const set = (i: number, part: Partial<Item>) => patch({ items: s.items.map((x, k) => (k === i ? { ...x, ...part } : x)) });
  return (
    <>
      <Field icon={<LayoutGrid />} label="Layout">
        <Select<Layout> className={inputClass} ariaLabel="Layout" value={s.layout} onChange={(layout) => patch({ layout, items: s.items.length || !LAYOUT[layout].item ? s.items : newSlide(layout).items })} options={LAYOUTS.map((l) => ({ value: l, label: LAYOUT[l].label }))} />
      </Field>
      {s.layout === "quote" ? null : (
        <Field icon={<TypeIcon />} label="Heading">
          <Input aria-label="Heading" maxLength={200} placeholder={s.layout === "cover" ? "Quote title" : spec.label} value={s.heading} onChange={(e) => patch({ heading: e.target.value })} />
        </Field>
      )}
      {spec.text ? (
        <Field icon={<FileIcon />} label={spec.text}>
          <TextArea aria-label={spec.text} rows={s.layout === "text" || s.layout === "picture" || s.layout === "quote" ? 5 : 2} maxLength={4000} className="field-sizing-content" value={s.text} onChange={(e) => patch({ text: e.target.value })} />
        </Field>
      ) : null}
      {spec.image ? <Picture label={s.layout === "quote" ? "Portrait" : "Picture"} id={s.image} onChange={(image) => patch({ image })} /> : null}
      {spec.item ? (
        <div className="space-y-3">
          {s.items.map((x, i) => (
            <div key={i} className="flex items-start gap-1 border-l-2 border-line pl-3">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap gap-2">
                  {spec.item!.value ? <Input aria-label={`${spec.item!.value} ${i + 1}`} placeholder={spec.item!.value} maxLength={60} className="!w-32" value={x.value} onChange={(e) => set(i, { value: e.target.value })} /> : null}
                  <Input aria-label={`${spec.item!.title} ${i + 1}`} placeholder={spec.item!.title} maxLength={200} className="!w-auto min-w-0 flex-1 basis-40" value={x.title} onChange={(e) => set(i, { title: e.target.value })} />
                </div>
                {spec.item!.text ? <textarea aria-label={`${spec.item!.text} ${i + 1}`} placeholder={spec.item!.text} rows={1} maxLength={2000} className={`${areaClass} block resize-none field-sizing-content !py-1.5`} value={x.text} onChange={(e) => set(i, { text: e.target.value })} /> : null}
                {spec.item!.image ? <Picture label={`Photo ${i + 1}`} id={x.image} onChange={(image) => set(i, { image })} small /> : null}
              </div>
              {s.layout === "quote" ? null : (
                <IconButton label={`Remove ${spec.item!.one} ${i + 1}`} align="end" onClick={() => patch({ items: s.items.filter((_, k) => k !== i) })}>
                  <X size={14} />
                </IconButton>
              )}
            </div>
          ))}
          {s.items.length < (spec.most ?? 6) ? (
            <Button variant="plain" onClick={() => patch({ items: [...s.items, newItem()] })}>
              <Plus size={14} /> Add {spec.item.one}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function Picture({ label, id, onChange, small = false }: { label: string; id: string; onChange: (id: string) => void; small?: boolean }) {
  const { sb, ws } = useApp();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function take(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    try {
      onChange(await savePicture(sb, ws.id, f));
    } catch (e) {
      notify(plainError(e instanceof Error ? e.message : "", "Upload failed"));
    }
    setBusy(false);
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {small ? null : <span className="flex w-full items-center gap-1.5 text-[12px] text-muted"><ImageIcon size={14} /> {label}</span>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {id ? <img src={pictureUrl(id)} alt={label} className={small ? "size-8 rounded-md object-cover" : "h-16 max-w-40 rounded-md object-cover"} /> : null}
      <input ref={file} type="file" accept="image/*" aria-label={label} className="hidden" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      <Button variant="ghost" busy={busy} onClick={() => file.current?.click()}>
        <Upload size={14} /> {id ? "Replace" : small ? "Photo" : "Upload"}
      </Button>
      {id ? <IconButton label={`Remove ${label.toLowerCase()}`} onClick={() => onChange("")}><Trash size={14} /></IconButton> : null}
    </div>
  );
}

/** The slides as the client sees them. The open one shows even while it's empty. */
export function SlideStack({ slides, d, open, onOpen }: { slides: Slide[]; d: Deck; open?: string | null; onOpen?: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // The preview follows the slide that's being written.
  useEffect(() => {
    if (open) box.current?.querySelector(`[data-slide="${open}"]`)?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [open]);
  const list = onOpen ? slides.filter((s) => s.id === open || hasContent(s, d.lines)) : shownSlides(slides, d.lines);
  return (
    <div ref={box} className="space-y-4">
      {list.map((s, i) =>
        onOpen ? (
          <div key={s.id} data-slide={s.id} onClick={() => onOpen(s.id)} className={`cursor-pointer rounded-2xl outline-offset-2 ${s.id === open ? "outline-2 outline-brand" : ""}`}>
            <SlideView s={s} d={d} n={i + 1} of={list.length} ghost={s.id === open} />
          </div>
        ) : (
          <SlideView key={s.id} s={s} d={d} n={i + 1} of={list.length} />
        ),
      )}
    </div>
  );
}
