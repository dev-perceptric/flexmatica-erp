"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Floating } from "../Floating";
import { AlignLeft, ArrowDown, ArrowLeft, ArrowUp, Award, Branch, Building, Calendar, CalendarDays, Check, ChevronRight, Copy, ExternalLink, FileIcon, Grip, Hash, Heading, LayoutGrid, LinkIcon, List, ListIcon, Mail, Message, Monitor, MoreHorizontal, PagesIcon, Palette, Phone, Plus, Shapes, Smartphone, Star, Trash, Trending, TypeIcon, UserIcon, X } from "../Icons";
import { Menu } from "../RecordBits";
import { Select, selectField } from "../Select";
import { Badge, Button, Field as Row, IconButton, Input, Segmented, Switch, TextArea } from "../ui";
import type { Look, Style } from "@/lib/brand";
import { condWords, copyForm, hasOptions, isText, MAX, needsValues, newField, newId, newStep, OP_WORDS, opsFor, safeUrl, savesFor, without, type Cond, type CondOp, type Field, type FieldType, type Form, type SaveTo, type Step } from "@/lib/forms/schema";
import { Branded } from "../Branded";
import { TYPE } from "./bits";
import { Ask, FormSheet, rowsOf } from "./FormView";

export type Change = (next: Form, tag?: string) => void;
/** What's open beside the form: a question's id, "head" for the title, "after" for the last page, or nothing for the list. */
export type Picked = string | null;
export type MeetingType = { id: string; name: string; minutes: number };

const AFTER = "after";
const patchField = (f: Form, id: string, part: Partial<Field>): Form => ({ ...f, steps: f.steps.map((s) => ({ ...s, fields: s.fields.map((x) => (x.id === id ? { ...x, ...part } : x)) })) });
const patchStep = (f: Form, id: string, part: Partial<Step>): Form => ({ ...f, steps: f.steps.map((s) => (s.id === id ? { ...s, ...part } : s)) });
const stepOf = (f: Form, id: string) => f.steps.findIndex((s) => s.fields.some((x) => x.id === id));
/** Takes conditions off questions that would now be asked before what they read. */
function settle(f: Form): Form {
  const seen = new Set<string>();
  return { ...f, steps: f.steps.map((s) => ({ ...s, fields: s.fields.map((x) => { const y = x.show && !seen.has(x.show.field) ? { ...x, show: null } : x; seen.add(x.id); return y; }), jumps: s.jumps.filter((j) => seen.has(j.when.field)) })) };
}
/** One place up or down, over to the next page at the end of this one. */
function shift(f: Form, id: string, by: 1 | -1): Form {
  const i = stepOf(f, id);
  const at = f.steps[i]!.fields.findIndex((x) => x.id === id);
  const x = f.steps[i]!.fields[at]!;
  const to = at + by;
  if (to >= 0 && to < f.steps[i]!.fields.length) return settle(put(f, x, f.steps[i]!.id, to));
  const next = f.steps[i + by];
  return next ? settle(put(f, x, next.id, by > 0 ? 0 : next.fields.length)) : f;
}
/** A question at a place on a page, wherever it was before. */
const put = (f: Form, x: Field, step: string, at: number): Form => ({ ...f, steps: f.steps.map((s) => { const rest = s.fields.filter((y) => y.id !== x.id); return s.id === step ? { ...s, fields: [...rest.slice(0, at), x, ...rest.slice(at)] } : { ...s, fields: rest }; }) });

const CONTACT: { save: SaveTo; type: FieldType; label: string; icon: React.ReactNode }[] = [
  { save: "name", type: "text", label: "Full name", icon: <UserIcon size={14} /> },
  { save: "email", type: "email", label: "Work email", icon: <Mail size={14} /> },
  { save: "phone", type: "phone", label: "Phone number", icon: <Phone size={14} /> },
  { save: "company", type: "text", label: "Company", icon: <Building size={14} /> },
  { save: "website", type: "url", label: "Website", icon: TYPE.url.icon },
  { save: "title", type: "text", label: "Job title", icon: <Award size={14} /> },
];
const SAVE_WORDS: Record<SaveTo, string> = { name: "Full name", email: "Email address", phone: "Phone number", title: "Job title", company: "Company", website: "Website" };
const ASKS: FieldType[] = ["text", "textarea", "number", "choice", "multi", "dropdown", "checkbox", "date", "rating", "file"];
const fresh = (type: FieldType): Field => newField(type, { options: hasOptions(type) ? [1, 2, 3].map((n) => ({ id: newId(), label: `Choice ${n}` })) : [] });

function AddMenu({ anchor, onAdd, onClose }: { anchor: React.RefObject<HTMLElement | null>; onAdd: (f: Field) => void; onClose: () => void }) {
  const group = (label: string, items: { key: string; label: string; icon: React.ReactNode; make: () => Field }[]) => (
    <div role="group" aria-label={label}>
      <p className="label-mono px-2 pt-2 pb-1">{label}</p>
      <div className="grid grid-cols-2">
        {items.map((i) => (
          <button key={i.key} type="button" role="menuitem" onClick={() => { onAdd(i.make()); onClose(); }} className="flex min-h-8 items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] hover:bg-hover focus-visible:bg-hover"><span className="flex shrink-0 text-faint">{i.icon}</span> {i.label}</button>
        ))}
      </div>
    </div>
  );
  return (
    <Floating anchor={anchor} onClose={onClose} role="menu" aria-label="Question types" maxHeight={460} className="w-[320px] max-w-[calc(100vw-16px)] rounded-lg bg-panel p-1 pb-2 shadow-pop">
      {group("Contact", CONTACT.map((c) => ({ key: c.save, label: c.label, icon: c.icon, make: () => newField(c.type, { label: c.label, save: c.save, required: c.save === "email" || c.save === "name" }) })))}
      {group("Questions", ASKS.map((t) => ({ key: t, label: TYPE[t].label, icon: TYPE[t].icon, make: () => fresh(t) })))}
      {group("Text", (["heading", "paragraph"] as const).map((t) => ({ key: t, label: TYPE[t].label, icon: TYPE[t].icon, make: () => fresh(t) })))}
    </Floating>
  );
}
function AddHere({ onAdd, small = false, disabled }: { onAdd: (f: Field) => void; small?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  if (disabled) return null;
  return (
    <>
      {small ? (
        <button ref={ref} type="button" aria-label="Add question here" aria-expanded={open} onClick={() => setOpen(true)} className="build-plus"><span><Plus size={13} /></span></button>
      ) : (
        <button ref={ref} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(true)} className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line-strong text-[13px] text-muted transition-colors hover:border-brand hover:text-ink"><Plus size={14} /> Add question</button>
      )}
      {open ? <AddMenu anchor={ref} onAdd={onAdd} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** The form in the middle, as visitors see it, and what's picked in it on the right. */
export function Build({ form, change, picked, pick, page, setPage, kind, look, logo, agency, meetings }: { form: Form; change: Change; picked: Picked; pick: (p: Picked) => void; page: string; setPage: (id: string) => void; kind: "lead" | "client"; look: Look; logo: string | null; agency: string; meetings: MeetingType[] }) {
  const [wide, setWide] = useState<"wide" | "phone">("wide");
  const [side, setSide] = useState<"questions" | "design">("questions");
  const [show, setShow] = useState<"form" | "panel">("form");
  const at = page === AFTER ? AFTER : (form.steps.find((s) => s.id === page)?.id ?? form.steps[0]!.id);
  const step = form.steps.find((s) => s.id === at);
  const n = form.steps.findIndex((s) => s.id === at);
  const style = form.style ?? look.style;
  const open = (id: Picked) => {
    pick(id);
    setSide("questions");
    if (id === AFTER) setPage(AFTER);
    else if (id && id !== "head") setPage(form.steps[stepOf(form, id)]!.id);
  };
  const go = (id: string) => { setPage(id); pick(id === AFTER ? AFTER : null); if (id === AFTER) setSide("questions"); };
  const add = (f: Field, place: number, to = step!.id) => { change(put(form, f, to, place)); setPage(to); pick(f.id); setSide("questions"); };
  const addPage = () => { const s = newStep(); change({ ...form, steps: [...form.steps, s] }); setPage(s.id); pick(null); };
  const remove = (id: string) => { change(without(form, id)); pick(null); };
  const copy = (id: string) => {
    const i = stepOf(form, id);
    const x = form.steps[i]!.fields.find((y) => y.id === id)!;
    const made = { ...copyForm({ ...form, steps: [{ ...newStep([x]) }] }).steps[0]!.fields[0]!, show: x.show };
    change(put(form, made, form.steps[i]!.id, form.steps[i]!.fields.indexOf(x) + 1));
    pick(made.id);
  };
  const field = picked ? form.steps.flatMap((s) => s.fields).find((f) => f.id === picked) : undefined;

  const pill = (id: string, label: React.ReactNode) => (
    <button key={id} type="button" aria-current={at === id ? "page" : undefined} onClick={() => go(id)} className={`inline-flex min-h-8 items-center gap-1.5 rounded-round px-3 text-[12px] font-medium transition-[background-color,color,box-shadow] duration-[var(--duration-fast)] ${at === id ? "bg-brand text-white" : "bg-panel text-muted shadow-chip hover:text-ink"}`}>{label}</button>
  );
  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <div className="flex justify-center border-b border-line p-2 lg:hidden">
        <Segmented value={show} onChange={setShow} options={[{ value: "form", label: "Form", icon: <Monitor size={14} /> }, { value: "panel", label: "Editor", icon: <ListIcon size={14} /> }]} />
      </div>
      <div className={`min-h-0 min-w-0 flex-1 overflow-y-auto bg-canvas ${show === "form" ? "" : "hidden lg:block"}`}>
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-canvas px-(--gutter) py-3">
          <div role="group" aria-label="Pages" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {form.steps.map((s, i) => pill(s.id, `Page ${i + 1}`))}
            {pill(AFTER, "Thank-you page")}
            {form.steps.length < MAX.steps ? <IconButton label="Add page" onClick={addPage}><Plus size={15} /></IconButton> : null}
          </div>
          <span className="max-lg:hidden"><Segmented value={wide} onChange={setWide} options={[{ value: "wide", label: "Computer", icon: <Monitor size={14} /> }, { value: "phone", label: "Phone", icon: <Smartphone size={14} /> }]} /></span>
        </div>
        <div className="px-4 pt-2 pb-16 md:px-8">
          <div className="mx-auto w-full transition-[max-width] duration-[var(--duration-normal)] ease-[var(--ease-out)]" style={{ maxWidth: wide === "wide" ? 640 : 390 }} data-phone={wide === "phone" || undefined}>
            <Branded look={{ ...look, style }}>
              <FormSheet style={style} agency={agency} logo={form.logo ? logo : false} progress={step && form.progress && form.steps.length > 1 ? (n + 1) / form.steps.length : null}>
                {step ? (
                  <>
                    {n === 0 ? (
                      <Slot on={picked === "head"} label="Form title" onPick={() => open("head")}>
                        <h2 className={`f-title ${form.title ? "" : "f-faint"}`}>{form.title || "Form title"}</h2>
                        {form.intro ? <p className="f-intro">{form.intro}</p> : null}
                      </Slot>
                    ) : null}
                    {step.title ? <h3 className="f-step mt-6">{step.title}</h3> : null}
                    <div className="mt-6">
                      {rowsOf(step.fields).map((row) => (
                        <div key={row[0]!.id}>
                          <AddHere small onAdd={(f) => add(f, step.fields.indexOf(row[0]!))} />
                          <div className="f-row" data-two={(row.length > 1 && wide === "wide") || undefined}>
                            {row.map((f) => (
                              <Slot key={f.id} on={picked === f.id} label={f.label || "Untitled question"} onPick={() => open(f.id)} rule={f.show ? condWords(form, f.show) : undefined}
                                tools={
                                  <>
                                    <IconButton label="Up" onClick={() => change(shift(form, f.id, -1))}><ArrowUp size={14} /></IconButton>
                                    <IconButton label="Down" onClick={() => change(shift(form, f.id, 1))}><ArrowDown size={14} /></IconButton>
                                    <IconButton label="Duplicate" onClick={() => copy(f.id)}><Copy size={14} /></IconButton>
                                    <IconButton label="Delete" onClick={() => remove(f.id)}><Trash size={14} /></IconButton>
                                  </>
                                }>
                                <Ask f={f} value={undefined} onChange={() => {}} big={form.mode === "screens"} />
                              </Slot>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-5"><AddHere onAdd={(f) => add(f, step.fields.length)} disabled={step.fields.length >= MAX.fields} /></div>
                    <div className="mt-6 flex justify-end"><button type="button" className="f-go" onClick={() => { pick(null); setSide("design"); setShow("panel"); }}>{n === form.steps.length - 1 ? form.button : "Next"}</button></div>
                  </>
                ) : (
                  <Slot on={picked === AFTER} label="Thank-you page" onPick={() => open(AFTER)}>
                    <span className="f-done"><Check size={24} /></span>
                    <h2 className="f-title mt-5">{form.after.kind === "redirect" ? "Redirect" : form.after.title || "Thank you"}</h2>
                    <p className="f-intro">{form.after.kind === "redirect" ? form.after.url || "Web address required" : form.after.text}</p>
                    {form.after.kind === "meeting" ? (
                      <div className="mt-6 flex items-center gap-3 rounded-lg bg-panel p-4 text-[14px] text-ink shadow-card"><CalendarDays size={18} className="text-faint" /> <span className="min-w-0 font-medium wrap-anywhere">{meetings.find((m) => m.id === form.after.meeting)?.name ?? "Meeting type required"}</span></div>
                    ) : null}
                  </Slot>
                )}
              </FormSheet>
            </Branded>
          </div>
        </div>
      </div>
      <aside aria-label="Editor" className={`min-h-0 w-full flex-1 overflow-y-auto border-line bg-panel lg:w-[348px] lg:flex-none lg:border-l ${show === "panel" ? "" : "hidden lg:block"}`}>
        {field ? (
          <EditField key={field.id} form={form} f={field} change={change} back={() => pick(null)} remove={() => remove(field.id)} />
        ) : picked === "head" ? (
          <PanelOf title="Form title" back={() => pick(null)}>
            <Row icon={<Heading />} label="Title"><Input aria-label="Title" autoFocus maxLength={200} value={form.title} onChange={(e) => change({ ...form, title: e.target.value }, "title")} /></Row>
            <Row icon={<AlignLeft />} label="Introduction"><TextArea aria-label="Introduction" rows={4} maxLength={2000} value={form.intro} onChange={(e) => change({ ...form, intro: e.target.value }, "intro")} /></Row>
          </PanelOf>
        ) : picked === AFTER ? (
          <AfterPanel form={form} change={change} back={() => { pick(null); setPage(form.steps[0]!.id); }} meetings={meetings} />
        ) : (
          <>
            <div className="sticky top-0 z-10 flex justify-center border-b border-line bg-panel p-2.5">
              <Segmented value={side} onChange={setSide} options={[{ value: "questions", label: "Questions", icon: <List size={14} /> }, { value: "design", label: "Design", icon: <Palette size={14} /> }]} />
            </div>
            {side === "questions" ? <Outline form={form} change={change} open={open} page={at} go={go} add={add} addPage={addPage} kind={kind} /> : <Design form={form} change={change} agencyStyle={look.style} />}
          </>
        )}
      </aside>
    </div>
  );
}

/** A part of the form that opens in the editor when it's pressed. What's in it can't be used here, only looked at. */
function Slot({ on, label, onPick, tools, rule, children }: { on: boolean; label: string; onPick: () => void; tools?: React.ReactNode; rule?: string; children: React.ReactNode }) {
  return (
    <div className="build-slot" data-on={on || undefined} data-rule={rule ? true : undefined}>
      {rule ? <span className="build-rule"><Branch size={12} /> <span className="min-w-0 wrap-anywhere">Shown if {rule}</span></span> : null}
      <div inert>{children}</div>
      <button type="button" aria-label={`Edit ${label}`} aria-pressed={on} onClick={onPick} className="absolute inset-0 cursor-pointer rounded-[inherit]" />
      {on && tools ? <div role="toolbar" aria-label="Question" className="build-tools rise">{tools}</div> : null}
    </div>
  );
}

function PanelOf({ title, back, children, aside }: { title: string; back: () => void; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <>
      <div className="sticky top-0 z-10 flex min-h-12 items-center gap-1 border-b border-line bg-panel px-2">
        <IconButton label="Back" align="start" onClick={back}><ArrowLeft size={15} /></IconButton>
        <h2 className="min-w-0 flex-1 text-[13px] font-medium">{title}</h2>
        {aside}
      </div>
      <div className="space-y-4 p-4">{children}</div>
    </>
  );
}
const Toggle = ({ label, icon, on, onChange }: { label: string; icon: React.ReactNode; on: boolean; onChange: (v: boolean) => void }) => (
  <div className="flex min-h-8 items-center gap-2 text-[13px]"><span className="flex text-faint">{icon}</span><span className="flex-1">{label}</span><Switch label={label} on={on} onChange={onChange} /></div>
);

// The list of questions, by page ---------------------------------------------------------------------------------------------

function Outline({ form, change, open, page, go, add, addPage, kind }: { form: Form; change: Change; open: (id: Picked) => void; page: string; go: (id: string) => void; add: (f: Field, at: number, step?: string) => void; addPage: () => void; kind: "lead" | "client" }) {
  const [drag, setDrag] = useState("");
  const [over, setOver] = useState("");
  const drop = (step: string, at: number) => {
    const x = form.steps.flatMap((s) => s.fields).find((f) => f.id === drag);
    setDrag("");
    setOver("");
    if (!x) return;
    // Its own old place is out of the way once it's lifted.
    const from = form.steps.find((s) => s.id === step)!.fields.findIndex((f) => f.id === drag);
    change(settle(put(form, x, step, from >= 0 && from < at ? at - 1 : at)));
  };
  const zone = (step: string, at: number) => ({
    onDragOver: (e: React.DragEvent) => { if (drag) { e.preventDefault(); setOver(`${step}:${at}`); } },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); drop(step, at); },
  });
  const movePage = (i: number, by: number) => { const steps = [...form.steps]; const [s] = steps.splice(i, 1); steps.splice(i + by, 0, s!); change(settle({ ...form, steps })); };
  const dropPage = (i: number) => { let f = form; for (const x of form.steps[i]!.fields) f = without(f, x.id); f = { ...f, steps: f.steps.filter((_, k) => k !== i).map((s) => ({ ...s, jumps: s.jumps.filter((j) => j.to !== form.steps[i]!.id) })) }; change(f); };
  return (
    <div className="space-y-5 p-3">
      {form.steps.map((s, i) => (
        <section key={s.id} aria-label={`Page ${i + 1}`}>
          <div className="flex min-h-8 items-center gap-1 pl-2">
            <button type="button" onClick={() => go(s.id)} className={`flex shrink-0 items-center gap-1.5 text-[12px] font-medium ${page === s.id ? "text-ink" : "text-muted hover:text-ink"}`}><FileIcon size={13} className="text-faint" /> Page {i + 1}</button>
            <input aria-label={`Title of page ${i + 1}`} placeholder="Page title" maxLength={120} value={s.title} onChange={(e) => change(patchStep(form, s.id, { title: e.target.value }), `step:${s.id}`)} className="ml-1 min-h-7 min-w-0 flex-1 rounded-sm bg-transparent px-1.5 text-[12px] text-muted outline-none placeholder:text-light hover:bg-hover focus:bg-panel focus:shadow-focus max-md:text-[16px]" />
            <Menu label={`Page ${i + 1} actions`} icon={<MoreHorizontal size={14} />} items={[
              ...(i > 0 ? [{ label: "Move up", icon: <ArrowUp size={14} />, onClick: () => movePage(i, -1) }] : []),
              ...(i < form.steps.length - 1 ? [{ label: "Move down", icon: <ArrowDown size={14} />, onClick: () => movePage(i, 1) }] : []),
              ...(form.steps.length > 1 ? [{ label: "Delete page", icon: <Trash size={14} />, danger: true, onClick: () => dropPage(i) }] : [{ label: "Add page", icon: <Plus size={14} />, onClick: addPage }]),
            ]} />
          </div>
          <ul className="mt-0.5" onDragLeave={() => setOver("")}>
            {s.fields.map((f, k) => (
              <li key={f.id} {...zone(s.id, k)} draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDrag(f.id); }} onDragEnd={() => { setDrag(""); setOver(""); }} className={`group/f relative rounded-md ${drag === f.id ? "opacity-40" : ""}`}>
                {over === `${s.id}:${k}` ? <span aria-hidden className="absolute inset-x-1 -top-px h-0.5 rounded-round bg-signal" /> : null}
                <button type="button" onClick={() => open(f.id)} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover">
                  <span className="flex shrink-0 text-faint">{TYPE[f.type].icon}</span>
                  <span className={`min-w-0 flex-1 wrap-anywhere ${f.label ? "" : "text-faint"}`}>{f.label || "Untitled question"}{f.required ? <span className="text-danger"> *</span> : null}</span>
                  {f.show ? <Branch size={13} className="text-signal" /> : null}
                  <Grip size={13} className="cursor-grab text-light opacity-0 transition-opacity group-hover/f:opacity-100 max-md:hidden" />
                </button>
              </li>
            ))}
            <li {...zone(s.id, s.fields.length)} className="relative pt-1">
              {over === `${s.id}:${s.fields.length}` ? <span aria-hidden className="absolute inset-x-1 top-0 h-0.5 rounded-round bg-signal" /> : null}
              <AddHere onAdd={(f) => add(f, s.fields.length, s.id)} disabled={s.fields.length >= MAX.fields} />
            </li>
          </ul>
        </section>
      ))}
      <div className="border-t border-line pt-3">
        <button type="button" onClick={() => open(AFTER)} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-hover"><Check size={14} className="text-faint" /> <span className="flex-1">Thank-you page</span> <ChevronRight size={14} className="text-faint" /></button>
        {form.steps.length < MAX.steps ? <button type="button" onClick={addPage} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-hover"><PagesIcon size={14} className="text-faint" /> Add page</button> : null}
      </div>
      {kind === "lead" && !form.steps.some((s) => s.fields.some((f) => f.type === "email" && f.required)) ? <p className="rounded-md bg-hover px-3 py-2 text-[12px] text-muted">Required before publishing: an email question.</p> : null}
    </div>
  );
}

// One question -------------------------------------------------------------------------------------------------------------------

function EditField({ form, f, change, back, remove }: { form: Form; f: Field; change: Change; back: () => void; remove: () => void }) {
  const set = (part: Partial<Field>, tag?: string) => change(patchField(form, f.id, part), tag && `${f.id}:${tag}`);
  const [more, setMore] = useState(Boolean(f.help || f.placeholder || f.half || f.min !== null || f.max !== null));
  const retype = (type: FieldType) => set({
    type,
    options: hasOptions(type) ? (f.options.length ? f.options : fresh(type).options) : [],
    other: hasOptions(type) && f.other,
    save: savesFor(type).find((k) => k === f.save) ?? (type === "email" || type === "phone" ? savesFor(type)[0]! : null),
    required: !isText(type) && f.required,
    min: null,
    max: null,
  });
  const saves = savesFor(f.type);
  const typed = ["text", "textarea", "email", "phone", "url", "number", "dropdown", "date"].includes(f.type);
  const limit = (label: string, key: "min" | "max") => (
    <Row icon={<Hash />} label={label}><Input aria-label={label} inputMode="decimal" value={f[key] ?? ""} onChange={(e) => { const v = e.target.value.trim(); if (!v || Number.isFinite(Number(v))) set({ [key]: v ? Number(v) : null }, key); }} /></Row>
  );
  return (
    <PanelOf title={TYPE[f.type].label} back={back} aside={<IconButton label="Delete question" align="end" onClick={remove}><Trash size={14} /></IconButton>}>
      <Row icon={<TypeIcon />} label={isText(f.type) ? "Text" : "Question"}><TextArea aria-label={isText(f.type) ? "Text" : "Question"} autoFocus rows={f.type === "paragraph" ? 4 : 2} maxLength={300} value={f.label} onChange={(e) => set({ label: f.type === "paragraph" ? e.target.value : e.target.value.replace(/\n/g, " ") }, "label")} /></Row>
      <Row icon={<Shapes />} label="Field type"><Select<FieldType> className={selectField} ariaLabel="Field type" value={f.type} onChange={retype} options={(Object.keys(TYPE) as FieldType[]).map((t) => ({ value: t, label: TYPE[t].label }))} /></Row>
      {isText(f.type) ? null : <Toggle label="Required" icon={<Star size={14} />} on={f.required} onChange={(required) => set({ required })} />}
      {hasOptions(f.type) ? <Options f={f} set={set} /> : null}
      {saves.length ? (
        <Row icon={<UserIcon />} label="Contact field"><Select className={selectField} ariaLabel="Contact field" value={f.save ?? ""} onChange={(v) => set({ save: (v || null) as SaveTo | null })} options={[{ value: "", label: "None" }, ...saves.map((k) => ({ value: k as string, label: SAVE_WORDS[k] }))]} /></Row>
      ) : null}
      <CondField form={form} f={f} set={(show) => set({ show }, "show")} />
      {isText(f.type) ? null : (
        <div className="border-t border-line pt-3">
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-8 w-full items-center gap-1.5 text-left text-[13px] font-medium"><ChevronRight size={14} className={`text-faint transition-transform ${more ? "rotate-90" : ""}`} /> More options</button>
          {more ? (
            <div className="rise mt-2 space-y-4">
              <Row icon={<Message />} label="Help text"><Input aria-label="Help text" maxLength={500} value={f.help} onChange={(e) => set({ help: e.target.value }, "help")} /></Row>
              {typed ? <Row icon={<AlignLeft />} label="Placeholder"><Input aria-label="Placeholder" maxLength={200} value={f.placeholder} onChange={(e) => set({ placeholder: e.target.value }, "placeholder")} /></Row> : null}
              {f.type === "number" ? <div className="grid grid-cols-2 gap-3">{limit("Minimum", "min")}{limit("Maximum", "max")}</div> : null}
              {f.type === "multi" ? limit("Maximum selections", "max") : null}
              {f.type === "rating" ? <Row icon={<Trending />} label="Scale"><Segmented value={String(f.max ?? 5)} onChange={(v) => set({ max: Number(v) })} options={["3", "5", "10"].map((v) => ({ value: v, label: v }))} /></Row> : null}
              <Toggle label="Half width" icon={<LayoutGrid size={14} />} on={f.half} onChange={(half) => set({ half })} />
            </div>
          ) : null}
        </div>
      )}
    </PanelOf>
  );
}

function Options({ f, set }: { f: Field; set: (part: Partial<Field>, tag?: string) => void }) {
  const [bulk, setBulk] = useState<string | null>(null);
  const [drag, setDrag] = useState(-1);
  const list = useRef<HTMLUListElement>(null);
  const focus = (i: number) => requestAnimationFrame(() => list.current?.querySelectorAll("input")[i]?.focus());
  const at = (i: number, label: string) => set({ options: f.options.map((o, k) => (k === i ? { ...o, label } : o)) }, `o${i}`);
  const add = (i = f.options.length) => { if (f.options.length >= MAX.options) return; set({ options: [...f.options.slice(0, i), { id: newId(), label: "" }, ...f.options.slice(i)] }); focus(i); };
  const drop = (i: number) => { set({ options: f.options.filter((_, k) => k !== i) }); focus(Math.max(0, i - 1)); };
  // Choices that stay keep their ids, so conditions and earlier answers still know them.
  const paste = () => { const have = new Map(f.options.map((o) => [o.label, o.id])); const lines = [...new Set((bulk ?? "").split("\n").map((l) => l.trim().slice(0, 200)).filter(Boolean))].slice(0, MAX.options); set({ options: lines.map((label) => ({ id: have.get(label) ?? newId(), label })) }); setBulk(null); };
  return (
    <Row icon={<List />} label="Choices" aside={<button type="button" className="text-[12px] text-muted hover:text-ink" onClick={() => setBulk(bulk === null ? f.options.map((o) => o.label).join("\n") : null)}>{bulk === null ? "Edit as list" : "Cancel"}</button>}>
      {bulk !== null ? (
        <div className="space-y-2"><TextArea aria-label="One choice per line" autoFocus rows={8} value={bulk} placeholder="One choice per line" onChange={(e) => setBulk(e.target.value)} /><Button onClick={paste}><Check size={14} /> Apply</Button></div>
      ) : (
        <>
          <ul ref={list} className="space-y-1">
            {f.options.map((o, i) => (
              <li key={o.id} className={`flex items-center gap-1 ${drag === i ? "opacity-40" : ""}`} onDragOver={(e) => { if (drag >= 0) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (drag < 0) return; const next = [...f.options]; const [x] = next.splice(drag, 1); next.splice(i, 0, x!); set({ options: next }); setDrag(-1); }}>
                <span aria-hidden draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDrag(i); }} onDragEnd={() => setDrag(-1)} className="flex cursor-grab py-2 text-light hover:text-muted"><Grip size={13} /></span>
                <Input aria-label={`Choice ${i + 1}`} maxLength={200} value={o.label} placeholder={`Choice ${i + 1}`} onChange={(e) => at(i, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(i + 1); } else if (e.key === "Backspace" && !o.label && f.options.length > 1) { e.preventDefault(); drop(i); } }} />
                <IconButton label={`Remove choice ${i + 1}`} align="end" onClick={() => drop(i)}><X size={13} /></IconButton>
              </li>
            ))}
          </ul>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={() => add()} className="flex min-h-8 items-center gap-1.5 text-[13px] text-muted hover:text-ink"><Plus size={14} /> Add choice</button>
            <label className="flex items-center gap-2 text-[12px] text-muted">Other <Switch label="Other" on={f.other} onChange={(other) => set({ other })} /></label>
          </div>
        </>
      )}
    </Row>
  );
}

function CondField({ form, f, set }: { form: Form; f: Field; set: (c: Cond | null) => void }) {
  const all = form.steps.flatMap((s) => s.fields);
  const before = all.slice(0, all.findIndex((x) => x.id === f.id)).filter((x) => !isText(x.type));
  if (!before.length) return null;
  return (
    <Row icon={<Branch />} label="Display condition" aside={f.show ? <button type="button" className="text-[12px] text-muted hover:text-ink" onClick={() => set(null)}>Remove</button> : undefined}>
      {f.show ? <CondEditor from={before} c={f.show} onChange={set} /> : <Button variant="ghost" onClick={() => set(startCond(before.findLast((x) => hasOptions(x.type)) ?? before.at(-1)!))}><Plus size={14} /> Add condition</Button>}
    </Row>
  );
}
export const startCond = (x: Field): Cond => ({ field: x.id, op: opsFor(x.type)[0]!, values: [] });

/** "Service area is Local or International", as three controls. */
export function CondEditor({ from, c, onChange }: { from: Field[]; c: Cond; onChange: (c: Cond) => void }) {
  const q = from.find((x) => x.id === c.field);
  const ops = q ? opsFor(q.type) : [];
  const flip = (v: string) => onChange({ ...c, values: c.values.includes(v) ? c.values.filter((x) => x !== v) : [...c.values, v] });
  return (
    <div className="space-y-2">
      <Select className={selectField} ariaLabel="Condition question" placeholder="Question" value={q ? c.field : ""} onChange={(id) => onChange(startCond(from.find((x) => x.id === id)!))} options={from.map((x) => ({ value: x.id, label: x.label || "Untitled question" }))} />
      {q ? <Select<CondOp> className={selectField} ariaLabel="Condition" value={ops.includes(c.op) ? c.op : ops[0]!} onChange={(op) => onChange({ ...c, op, values: needsValues(op) && needsValues(c.op) ? c.values : [] })} options={ops.map((o) => ({ value: o, label: OP_WORDS[o] }))} /> : null}
      {q && needsValues(c.op) ? (
        hasOptions(q.type) ? (
          <div role="group" aria-label="Condition choices" className="flex flex-wrap gap-1.5">
            {[...q.options, ...(q.other ? [{ id: "other", label: "Other" }] : [])].map((o) => {
              const on = c.values.includes(o.id);
              return <button key={o.id} type="button" aria-pressed={on} onClick={() => flip(o.id)} className={`inline-flex min-h-7 items-center gap-1.5 rounded-md px-2 text-left text-[12px] transition-colors ${on ? "bg-brand text-white" : "bg-panel text-muted shadow-chip hover:text-ink"}`}>{on ? <Check size={12} /> : null} {o.label || "Choice"}</button>;
            })}
          </div>
        ) : (
          <Input aria-label="Condition value" maxLength={200} value={c.values[0] ?? ""} onChange={(e) => onChange({ ...c, values: e.target.value ? [e.target.value] : [] })} />
        )
      ) : null}
    </div>
  );
}

// The last page and the look -------------------------------------------------------------------------------------------------------

function AfterPanel({ form, change, back, meetings }: { form: Form; change: Change; back: () => void; meetings: MeetingType[] }) {
  const a = form.after;
  const set = (part: Partial<Form["after"]>, tag?: string) => change({ ...form, after: { ...a, ...part } }, tag && `after:${tag}`);
  return (
    <PanelOf title="Thank-you page" back={back}>
      <Row icon={<ExternalLink />} label="After submission">
        <Segmented value={a.kind} onChange={(kind) => set({ kind, ...(kind === "meeting" && !a.meeting && meetings[0] ? { meeting: meetings[0].id } : {}) })} options={[{ value: "message", label: "Message" }, { value: "meeting", label: "Booking" }, { value: "redirect", label: "Redirect" }]} />
      </Row>
      {a.kind === "redirect" ? (
        <Row icon={<LinkIcon />} label="Web address" error={a.url && !safeUrl(a.url) ? "Valid https address required" : undefined}><Input aria-label="Web address" inputMode="url" maxLength={1000} placeholder="https://" value={a.url} onChange={(e) => set({ url: e.target.value }, "url")} /></Row>
      ) : (
        <>
          <Row icon={<Heading />} label="Heading"><Input aria-label="Heading" maxLength={200} value={a.title} onChange={(e) => set({ title: e.target.value }, "title")} /></Row>
          <Row icon={<AlignLeft />} label="Message"><TextArea aria-label="Message" rows={3} maxLength={2000} value={a.text} onChange={(e) => set({ text: e.target.value }, "text")} /></Row>
        </>
      )}
      {a.kind === "meeting" ? (
        <Row icon={<Calendar />} label="Meeting type">
          {meetings.length ? <Select className={selectField} ariaLabel="Meeting type" value={a.meeting} placeholder="Select" onChange={(meeting) => set({ meeting })} options={meetings.map((m) => ({ value: m.id, label: m.name, hint: `${m.minutes} min` }))} /> : <Link href="/meetings/types" className="inline-flex min-h-8 items-center gap-1.5 text-[13px] underline-offset-2 hover:underline"><Plus size={14} /> New meeting type</Link>}
        </Row>
      ) : null}
    </PanelOf>
  );
}

const LOOKS: { value: Style | "brand"; label: string }[] = [{ value: "brand", label: "Brand style" }, { value: "modern", label: "Modern" }, { value: "bold", label: "Bold" }, { value: "editorial", label: "Editorial" }];
function Design({ form, change, agencyStyle }: { form: Form; change: Change; agencyStyle: Style }) {
  return (
    <div className="space-y-5 p-4">
      <Row icon={<Palette />} label="Style">
        <div role="radiogroup" aria-label="Style" className="grid grid-cols-2 gap-2">
          {LOOKS.map((l) => {
            const on = (form.style ?? "brand") === l.value;
            const s = l.value === "brand" ? agencyStyle : l.value;
            return (
              <button key={l.value} type="button" role="radio" aria-checked={on} aria-label={l.label} onClick={() => change({ ...form, style: l.value === "brand" ? null : l.value })} className={`rounded-lg p-1.5 text-left transition-shadow ${on ? "shadow-[inset_0_0_0_1.5px_var(--accent-9)]" : "shadow-chip hover:shadow-pill-hover"}`}>
                <span aria-hidden className="build-thumb" data-style={s}><b /><i /><i /><u /></span>
                <span className="mt-1.5 flex flex-wrap items-center gap-1.5 px-0.5 text-[12px] font-medium">{l.label}{l.value === "brand" ? <Badge>{LOOKS.find((x) => x.value === agencyStyle)!.label}</Badge> : null}</span>
              </button>
            );
          })}
        </div>
      </Row>
      <Row icon={<LayoutGrid />} label="Layout"><Segmented value={form.mode} onChange={(mode) => change({ ...form, mode })} options={[{ value: "page", label: "Full page" }, { value: "screens", label: "One question at a time" }]} /></Row>
      <Row icon={<Check />} label="Submit button"><Input aria-label="Submit button" maxLength={60} value={form.button} onChange={(e) => change({ ...form, button: e.target.value }, "button")} /></Row>
      <div className="space-y-1 border-t border-line pt-3">
        <Toggle label="Logo" icon={<Award size={14} />} on={form.logo} onChange={(logo) => change({ ...form, logo })} />
        <Toggle label="Progress bar" icon={<Trending size={14} />} on={form.progress} onChange={(progress) => change({ ...form, progress })} />
      </div>
      <Link href="/settings/brand" className="inline-flex min-h-8 items-center gap-1.5 text-[13px] text-muted hover:text-ink"><Palette size={14} /> Brand settings</Link>
    </div>
  );
}
