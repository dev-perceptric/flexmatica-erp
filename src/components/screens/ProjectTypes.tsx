"use client";

import { useState } from "react";
import { askConfirm } from "../Dialogs";
import { FieldIcon } from "../FieldIcon";
import { ArrowDown, ArrowUp, Eye, MoreHorizontal, Pencil, Plus, Star, Trash } from "../Icons";
import { Modal } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { Select } from "../Select";
import { Badge, Button, Checkbox, ErrorNote, Field, IconButton, Input, inputClass, Loading, Switch, TextArea, useApp } from "../ui";
import { notify } from "../Undo";
import { formulaProblem, FUNCTIONS, TASK_VALUES, toIds, toNames } from "@/lib/formula";
import type { Tone } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { FIELD_KINDS, kindOf, type Kind, type Option, type TaskField, type TaskType } from "@/lib/rules";
import type { useShape } from "./fieldBits";
import type { Project } from "./projectBits";
import { saveError } from "./shared";

type Colors = { value: Tone; label: string }[];
const ROW = "flex min-h-10 items-center gap-2.5 py-1 text-[13px]";
const LEVELS = [{ value: 0, label: "Inside others", hint: "Like a task or a bug" }, { value: 1, label: "Holds the ones below", hint: "Like an epic" }, { value: 2, label: "One higher" }, { value: 3, label: "Two higher" }, { value: 4, label: "Highest" }];

/** The sorts of tasks a project has, and the fields of its own. */
export function TypesAndFields({ project: p, shape, ready, reload, colors, onChanged }: ReturnType<typeof useShape> & { project: Project; colors: Colors; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const [type, setType] = useState<TaskType | "new" | null>(null);
  const [field, setField] = useState<TaskField | "new" | null>(null);
  const done = () => { reload(); onChanged(); };
  async function put(run: () => PromiseLike<{ error: { message: string } | null }>, said?: string) {
    const { error } = await withRetry(run);
    notify(error ? plainError(error.message, "Couldn't save") : (said ?? "Saved"));
    done();
  }
  /** Every place is written again, so two of the same never stay. */
  async function order(table: "task_types" | "task_fields", ids: string[], i: number, by: number) {
    const [id] = ids.splice(i, 1);
    ids.splice(i + by, 0, id!);
    const all = await Promise.all(ids.map((x, n) => withRetry(() => sb.from(table).update({ position: n + 1 }).eq("id", x))));
    const bad = all.find((r) => r.error);
    if (bad) notify(plainError(bad.error!.message, "Couldn't save the order"));
    done();
  }
  const arrows = (table: "task_types" | "task_fields", list: { id: string }[], i: number) => (
    <>
      <IconButton label="Move up" className="size-7" disabled={!i} onClick={() => void order(table, list.map((x) => x.id), i, -1)}><ArrowUp size={13} /></IconButton>
      <IconButton label="Move down" className="size-7" disabled={i === list.length - 1} onClick={() => void order(table, list.map((x) => x.id), i, 1)}><ArrowDown size={13} /></IconButton>
    </>
  );
  async function dropType(t: TaskType) {
    if (await askConfirm(`Delete the type “${t.name}”?`, { body: `Its tasks become ${shape.types.find((x) => x.is_default)?.name ?? "the usual type"}. Fields only it had are turned off.`, ok: "Delete", danger: true })) await put(() => sb.from("task_types").delete().eq("id", t.id), "Type deleted");
  }
  async function dropField(f: TaskField) {
    if (await askConfirm(`Delete the field “${f.name}”?`, { body: "What's filled in on tasks goes with it. Turn it off to keep that.", ok: "Delete", danger: true })) await put(() => sb.from("task_fields").delete().eq("id", f.id), "Field deleted");
  }
  return (
    <>
      <FieldGroup id="project:types" title="Types" count={shape.types.length || undefined}>
        <div className="space-y-2 px-2 pt-1">
          {!ready ? <Loading /> : (
            <ul className="divide-y divide-line-light">
              {shape.types.map((t, i) => (
                <li key={t.id} className={ROW}>
                  <span className="min-w-0 flex-1 wrap-anywhere"><Badge tone={t.color}>{t.name}</Badge>{t.is_default ? <span className="ml-2 text-[12px] text-muted">For new tasks</span> : t.is_off ? <span className="ml-2 text-[12px] text-muted">Off</span> : null}</span>
                  <span className="flex">
                    {arrows("task_types", shape.types, i)}
                    <Menu label={`Actions for ${t.name}`} icon={<MoreHorizontal size={14} />} items={[
                      { label: "Edit", icon: <Pencil size={14} />, onClick: () => setType(t) },
                      ...(t.is_default ? [] : [
                        { label: "Use for new tasks", icon: <Star size={14} />, onClick: () => void put(() => sb.rpc("type_default", { p_type: t.id })) },
                        { label: t.is_off ? "Turn on" : "Turn off", icon: <Eye size={14} />, onClick: () => void put(() => sb.from("task_types").update({ is_off: !t.is_off }).eq("id", t.id)) },
                        { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void dropType(t) },
                      ]),
                    ]} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Button variant="ghost" onClick={() => setType("new")}><Plus size={13} /> Add type</Button>
        </div>
      </FieldGroup>
      <FieldGroup id="project:fields" title="Fields" count={shape.fields.length || undefined}>
        <div className="space-y-2 px-2 pt-1">
          {ready && !shape.fields.length ? <p className="text-[12px] text-muted">Add what else a task should say, like a budget or a channel.</p> : null}
          <ul className="divide-y divide-line-light">
            {shape.fields.map((f, i) => (
              <li key={f.id} className={ROW}>
                <FieldIcon own={kindOf(f.kind).icon} className="text-faint" />
                <span className="min-w-0 flex-1 wrap-anywhere">{f.name}{f.required ? <span className="text-danger"> *</span> : null}<span className="block text-[12px] text-muted">{[kindOf(f.kind).label, f.type_ids.length ? `only ${f.type_ids.map((id) => shape.types.find((t) => t.id === id)?.name).join(", ")}` : "", f.is_off ? "off" : ""].filter(Boolean).join(", ")}</span></span>
                <span className="flex">
                  {arrows("task_fields", shape.fields, i)}
                  <Menu label={`Actions for ${f.name}`} icon={<MoreHorizontal size={14} />} items={[
                    { label: "Edit", icon: <Pencil size={14} />, onClick: () => setField(f) },
                    { label: f.is_off ? "Turn on" : "Turn off", icon: <Eye size={14} />, onClick: () => void put(() => sb.from("task_fields").update({ is_off: !f.is_off }).eq("id", f.id)) },
                    { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void dropField(f) },
                  ]} />
                </span>
              </li>
            ))}
          </ul>
          <Button variant="ghost" onClick={() => setField("new")}><Plus size={13} /> Add field</Button>
        </div>
      </FieldGroup>
      {type ? <TypeForm ws={ws.id} project={p.id} was={type === "new" ? null : type} next={shape.types.length + 1} colors={colors} onClose={() => setType(null)} onDone={() => { setType(null); done(); }} /> : null}
      {field ? <FieldForm ws={ws.id} project={p.id} was={field === "new" ? null : field} all={shape.fields} types={shape.types} colors={colors} onClose={() => setField(null)} onDone={() => { setField(null); done(); }} /> : null}
    </>
  );
}

function TypeForm({ ws, project, was, next, colors, onClose, onDone }: { ws: string; project: string; was: TaskType | null; next: number; colors: Colors; onClose: () => void; onDone: () => void }) {
  const { sb } = useApp();
  const [v, setV] = useState({ name: was?.name ?? "", color: was?.color ?? ("green" as Tone), about: was?.about ?? "", level: was?.level ?? 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy) return;
    if (!v.name.trim()) return setError("Name required");
    setBusy(true);
    const { error: e } = await (was ? sb.from("task_types").update(v).eq("id", was.id) : sb.from("task_types").insert({ workspace_id: ws, project_id: project, position: next, ...v }));
    setBusy(false);
    if (e) return setError(saveError(e.message));
    notify("Type saved");
    onDone();
  }
  return (
    <Modal title={was ? "Edit type" : "New type"} submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save type</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input aria-label="Name" autoFocus maxLength={40} placeholder="Bug" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Color"><Select ariaLabel="Color" value={v.color} onChange={(color) => setV({ ...v, color })} options={colors.some((c) => c.value === v.color) ? colors : [{ value: v.color, label: "Own color" }, ...colors]} /></Field>
          <Field label="Level"><Select ariaLabel="Level" value={v.level} onChange={(level) => setV({ ...v, level })} options={LEVELS} /></Field>
        </div>
        <Field label="What it's for (optional)"><Input aria-label="What it's for" maxLength={300} value={v.about} onChange={(e) => setV({ ...v, about: e.target.value })} /></Field>
        <p className="text-[12px] text-muted">A task goes inside one of a higher level. On the lowest level they also go inside each other.</p>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

type Choice = Option & { row: string };
function FieldForm({ ws, project, was, all, types, colors, onClose, onDone }: { ws: string; project: string; was: TaskField | null; all: TaskField[]; types: TaskType[]; colors: Colors; onClose: () => void; onDone: () => void }) {
  const { sb } = useApp();
  const [v, setV] = useState({ name: was?.name ?? "", kind: was?.kind ?? ("text" as Kind), about: was?.about ?? "", required: was?.required ?? false, type_ids: was?.type_ids ?? [] });
  const blank = (color: Tone): Choice => ({ id: "", name: "", color, row: crypto.randomUUID() });
  const [options, setOptions] = useState<Choice[]>(() => (was?.options.length ? was.options.map((o) => ({ ...o, row: o.id })) : [blank(colors[0]!.value), blank(colors[1]!.value)]));
  const [formula, setFormula] = useState(() => (was ? toNames(was.formula, all) : ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choices = v.kind === "choice" || v.kind === "choices";
  const asks = v.kind !== "yes" && v.kind !== "formula";
  const others = all.filter((f) => f.id !== was?.id);
  const kept = toIds(formula, all);
  const wrong = v.kind === "formula" && formula.trim() ? formulaProblem(kept, all, was?.id ?? null) : null;
  async function save() {
    if (busy) return;
    if (!v.name.trim()) return setError("Name required");
    if (v.kind === "formula") { const bad = formulaProblem(kept, all, was?.id ?? null); if (bad) return setError(bad); }
    const named = options.filter((o) => o.name.trim());
    if (choices && !named.length) return setError("Add at least one choice");
    const lost = was && choices ? was.options.filter((o) => !named.some((n) => n.id === o.id)) : [];
    if (lost.length && !(await askConfirm(`Delete ${lost.length === 1 ? `the choice “${lost[0]!.name}”` : `${lost.length} choices`}?`, { body: "It's taken off every task that has it.", ok: "Delete", danger: true }))) return;
    setBusy(true);
    const row = { name: v.name.trim(), about: v.about.trim(), required: asks && v.required, type_ids: v.type_ids, formula: v.kind === "formula" ? kept : "", options: choices ? named.map((o) => ({ ...(o.id ? { id: o.id } : {}), name: o.name.trim(), color: o.color })) : [] };
    const { error: e } = await (was ? sb.from("task_fields").update(row).eq("id", was.id) : sb.from("task_fields").insert({ workspace_id: ws, project_id: project, kind: v.kind, position: all.length + 1, ...row }));
    setBusy(false);
    if (e) return setError(saveError(e.message));
    notify("Field saved");
    onDone();
  }
  const edit = (row: string, patch: Partial<Choice>) => setOptions(options.map((o) => (o.row === row ? { ...o, ...patch } : o)));
  const add = () => setOptions([...options, blank(colors[options.length % colors.length]!.value)]);
  const only = v.type_ids.length > 0;
  return (
    <Modal title={was ? "Edit field" : "New field"} submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save field</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><Input aria-label="Name" autoFocus maxLength={60} placeholder="Budget" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Kind">{was ? <span className="flex min-h-8 items-center gap-2 text-[13px]"><FieldIcon own={kindOf(v.kind).icon} className="text-faint" />{kindOf(v.kind).label}</span> : <Select ariaLabel="Kind" value={v.kind} onChange={(kind) => setV({ ...v, kind })} options={FIELD_KINDS.map((k) => ({ value: k.value, label: k.label, hint: k.hint }))} />}</Field>
        </div>
        {choices ? (
          <div className="space-y-2">
            <p className="text-[12px] text-muted">Choices</p>
            {options.map((o, i) => (
              <div key={o.row} className="flex items-center gap-2">
                <input value={o.name} maxLength={60} aria-label={`Choice ${i + 1}`} onChange={(e) => edit(o.row, { name: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && !(e.metaKey || e.ctrlKey)) { e.preventDefault(); if (o.name.trim() && i === options.length - 1) add(); } }} autoFocus={i > 1 && i === options.length - 1 && !o.name} className={`${inputClass} min-w-0 flex-1`} />
                <Select className="!w-28" ariaLabel={`Color of choice ${i + 1}`} value={o.color} onChange={(color) => edit(o.row, { color })} options={colors.some((c) => c.value === o.color) ? colors : [{ value: o.color, label: "Own color" }, ...colors]} />
                <IconButton label={`Remove choice ${i + 1}`} align="end" className="size-7 hover:!text-danger" disabled={options.length < 2} onClick={() => setOptions(options.filter((x) => x.row !== o.row))}><Trash size={13} /></IconButton>
              </div>
            ))}
            <Button variant="ghost" disabled={options.length >= 100} onClick={add}><Plus size={13} /> Add choice</Button>
          </div>
        ) : null}
        {v.kind === "formula" ? (
          <div className="space-y-2">
            <Field label="Formula" error={wrong ?? undefined}><TextArea aria-label="Formula" rows={3} maxLength={2000} spellCheck={false} placeholder='IF({Estimate} > 8, "Large", "Small")' value={formula} onChange={(e) => setFormula(e.target.value)} className="font-mono !text-[12px]" /></Field>
            <Select ariaLabel="Add a field to the formula" placeholder="Add a field" value="" onChange={(name) => name && setFormula(`${formula}${formula && !/[\s(]$/.test(formula) ? " " : ""}{${name}}`)} options={[...others.map((f) => ({ value: f.name, label: f.name, hint: kindOf(f.kind).label })), ...TASK_VALUES.filter((t) => !others.some((f) => f.name.toLowerCase() === t.label.toLowerCase())).map((t) => ({ value: t.label, label: t.label, hint: "Every task" }))]} />
            <p className="text-[12px] text-muted">Count with + - * / and compare with = &lt; &gt;. A date and a number is a later date, and two dates make a number of days. Functions: {FUNCTIONS.join(", ")}.</p>
          </div>
        ) : null}
        <Field label="Help text (optional)"><Input aria-label="Help text" maxLength={300} value={v.about} onChange={(e) => setV({ ...v, about: e.target.value })} /></Field>
        {asks ? (
          <div className="flex items-start gap-3">
            <Switch label="Required" on={v.required} onChange={(required) => setV({ ...v, required })} />
            <span className="min-w-0 text-[13px]"><span className="block font-medium">Required</span><span className="block text-[12px] text-muted">Asked for when someone adds a task. Tasks that are there already stay as they are.</span></span>
          </div>
        ) : null}
        {types.length > 1 ? (
          <div role="group" aria-label="Types with this field">
            <div className="flex items-start gap-3">
              <Switch label="Only for some types" on={only} onChange={(on) => setV({ ...v, type_ids: on ? [types.find((t) => t.is_default)?.id ?? types[0]!.id] : [] })} />
              <span className="min-w-0 text-[13px]"><span className="block font-medium">Only for some types</span></span>
            </div>
            {only ? <div className="flex flex-wrap gap-x-4 gap-y-2 pt-3 text-[13px]">{types.map((t) => <label key={t.id} className="flex items-center gap-1.5"><Checkbox label={t.name} checked={v.type_ids.includes(t.id)} disabled={v.type_ids.length === 1 && v.type_ids[0] === t.id} onChange={(on) => setV({ ...v, type_ids: on ? [...v.type_ids, t.id] : v.type_ids.filter((x) => x !== t.id) })} />{t.name}</label>)}</div> : null}
          </div>
        ) : null}
        {error && error !== wrong ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
