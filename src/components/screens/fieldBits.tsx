"use client";

import { useState } from "react";
import { EditableField } from "../EditableField";
import { FieldIcon } from "../FieldIcon";
import { Shapes } from "../Icons";
import type { Column } from "../ListTools";
import { Stars } from "../FieldBits";
import type { listSaver } from "../FieldColumns";
import { Badge, must, useApp, useLoad } from "../ui";
import { swapOne } from "@/lib/boardOrder";
import type { FieldType, FieldValue } from "@/lib/fieldTypes";
import { work } from "@/lib/formula";
import type { Part } from "@/lib/planning";
import type { Mate, State, Tone } from "@/lib/projects";
import { answerText, fieldsFor, formulaOf, kindOf, valueText, type TaskField, type TaskType } from "@/lib/rules";
import { LinkField } from "./RecordSheet";
import { blank, day } from "./shared";
import { Faces, mateChoices, nameIn, type Task } from "./taskBits";
import { Several } from "./TaskSheet";

// A project's types of tasks and its own fields: loading them, and filling them in on a task or in a list.

export type Shape = { types: TaskType[]; fields: TaskField[] };
const NONE: Shape = { types: [], fields: [] };
export const TYPE = "id, name, color, about, level, position, is_default, is_off";
export const FIELD = "id, name, kind, options, formula, about, type_ids, required, is_off, position";

/** The types and fields of a project that uses them. */
export function useShape(project: { id: string; parts: Part[] } | null | undefined) {
  const { sb } = useApp();
  const id = project?.parts.includes("types") ? project.id : null;
  const list = useLoad(async (): Promise<Shape> => {
    if (!id) return NONE;
    const [types, fields] = await Promise.all([sb.from("task_types").select(TYPE).eq("project_id", id).order("position").order("created_at"), sb.from("task_fields").select(FIELD).eq("project_id", id).order("position").order("created_at")]);
    return { types: must(types) as TaskType[], fields: must(fields) as TaskField[] };
  }, `shape:${id}`, id ? `scr:shape:${id}` : undefined);
  return { shape: list.data ?? NONE, ready: !!list.data, reload: list.reload };
}
export const typeOf = (types: TaskType[], id: string | null | undefined) => types.find((t) => t.id === id) ?? types.find((t) => t.is_default);
export const TypeTag = ({ type }: { type: TaskType | undefined }) => (type ? <Badge tone={type.color}>{type.name}</Badge> : null);

type Values = Pick<Task, "title" | "type_id" | "state_id" | "priority" | "estimate" | "start_on" | "due_at" | "created_at" | "done_at" | "fields">;
type Save = (key: string, value: FieldValue) => Promise<boolean>;
/** Every field a task of its type has, each saved as it's changed. */
export function FieldRows({ t, shape, states, team, people, today, locked = false, save }: { t: Values; shape: Shape; states: State[]; team: Mate[]; people: Mate[]; today: string; locked?: boolean; save: Save }) {
  const { ws } = useApp();
  const around = { fields: shape.fields, states, name: (id: string) => nameIn(team, id), today, zone: ws.timezone };
  return fieldsFor(shape.fields, typeOf(shape.types, t.type_id)?.id ?? null).map((f) => <FieldRow key={f.id} f={f} v={t.fields[f.id] ?? null} t={t} around={around} team={team} people={people} locked={locked} save={(v) => save(f.id, v)} />);
}

const PLAIN: Partial<Record<TaskField["kind"], FieldType>> = { text: "text", number: "number", yes: "checkbox", date: "date", link: "url", rating: "rating" };
function FieldRow({ f, v, t, around, team, people, locked, save }: { f: TaskField; v: unknown; t: Values; around: Parameters<typeof formulaOf>[2]; team: Mate[]; people: Mate[]; locked: boolean; save: (v: FieldValue) => Promise<boolean> }) {
  const icon = kindOf(f.kind).icon;
  const same = { label: f.name, icon, required: f.required };
  const plain = PLAIN[f.kind];
  const note = f.about ? <p className="px-2 pb-1 pl-[148px] text-[12px] text-faint wrap-anywhere">{f.about}</p> : null;
  const option = (id: unknown) => f.options.find((o) => o.id === id);
  let row: React.ReactNode;
  if (plain) row = <EditableField wrap {...same} readOnly={locked} type={plain} value={v as FieldValue} onSave={(x) => save(plain === "checkbox" && !x ? null : x)} />;
  else if (f.kind === "choice") row = <EditableField wrap {...same} readOnly={locked} type="select" options={f.options.map((o) => o.name)} config={{ colors: Object.fromEntries(f.options.map((o) => [o.name, o.color])) }} value={option(v)?.name ?? null} onSave={(x) => save(f.options.find((o) => o.name === x)?.id ?? null)} />;
  else if (f.kind === "choices") {
    const picked = ((v ?? []) as string[]).filter(option);
    row = <Several name="choices" {...same} empty="None" placeholder="Find a choice" locked={locked} picked={picked} choices={f.options.map((o) => ({ value: o.id, label: o.name, look: <Badge tone={o.color}>{o.name}</Badge> }))} show={<Tags f={f} ids={picked} />} onSave={(x) => save(x.length ? x : null)} />;
  } else if (f.kind === "people") {
    const who = (v ?? []) as string[];
    row = <Several name="people" {...same} empty="Nobody" placeholder="Find a teammate" locked={locked} picked={who} choices={mateChoices([...people, ...who.filter((a) => !people.some((p) => p.value === a)).map((a) => ({ value: a, label: nameIn(team, a) }))])} show={<Faces who={who} team={team} names />} onSave={(x) => save(x.length ? x : null)} />;
  } else if (f.kind === "slider") row = <LinkField name="slider" {...same}><Slide label={f.name} value={typeof v === "number" ? v : null} locked={locked} required={f.required} onSave={save} /></LinkField>;
  else {
    const { value, problem } = formulaOf(f, t, around);
    row = <LinkField name="formula" {...same}><span className="flex min-h-8 items-center text-[13px] wrap-anywhere">{problem ? <span className="text-warning">{problem}</span> : (answerText(value, (d) => day(d) ?? d) ?? <span className="text-faint">Empty</span>)}</span></LinkField>;
  }
  return <div data-field={f.name}>{row}{note}</div>;
}
const Tags = ({ f, ids }: { f: TaskField; ids: string[] }) => <span className="flex flex-wrap gap-1">{f.options.filter((o) => ids.includes(o.id)).map((o) => <Badge key={o.id} tone={o.color}>{o.name}</Badge>)}</span>;

/** 0 to 10. It saves when it's let go. */
function Slide({ label, value, locked, required, onSave }: { label: string; value: number | null; locked: boolean; required: boolean; onSave: (v: number | null) => Promise<boolean> }) {
  const [now, setNow] = useState<number | null>(null);
  const shown = now ?? value;
  const put = async (n: number) => { if (n !== value) await onSave(n); setNow(null); };
  return (
    <span className="flex min-h-8 items-center gap-3">
      <input type="range" min={0} max={10} step={1} aria-label={label} aria-valuetext={shown === null ? "Empty" : String(shown)} disabled={locked} value={shown ?? 0} onChange={(e) => setNow(Number(e.target.value))} onPointerUp={(e) => void put(Number(e.currentTarget.value))} onKeyUp={(e) => { if (/^(Arrow|Home|End|Page)/.test(e.key)) void put(Number(e.currentTarget.value)); }} onBlur={(e) => { if (now !== null) void put(Number(e.currentTarget.value)); }} className="min-w-0 max-w-40 flex-1 accent-signal" />
      <span className={`w-10 text-[13px] tabular-nums ${shown === null ? "text-faint" : ""}`}>{shown ?? "Empty"}</span>
      {value !== null && !locked && !required ? <button type="button" onClick={() => void onSave(null)} className="text-[12px] text-muted hover:text-ink hover:underline">Clear</button> : null}
    </span>
  );
}

/** A type and every field as columns of a project's list, to filter, sort, group and edit by. */
export function shapeColumns<T extends Task>(shape: Shape, save: ReturnType<typeof listSaver<T>>, o: { states: State[]; team: Mate[]; people: Mate[]; today: string; /** The agency's. */ zone: string; cards?: boolean }): Column<T>[] {
  if (!shape.types.length) return [];
  const { types, fields } = shape;
  const open = types.filter((x) => !x.is_off);
  const typeId = (v: FieldValue) => types.find((x) => x.name === v)?.id ?? null;
  const around = { fields, states: o.states, name: (id: string) => nameIn(o.team, id), today: o.today, zone: o.zone };
  const mate = (label: string) => o.people.find((m) => m.label === label)?.value ?? o.team.find((m) => m.label === label)?.value;
  const names = (v: FieldValue) => (Array.isArray(v) ? v.map(String) : []);
  const none = (v: string[]) => (v.length ? v : null);
  const out: Column<T>[] = [{
    key: "type", label: "Type", type: "select", icon: <Shapes size={13} />, options: types.map((x) => x.name), tones: Object.fromEntries(types.map((x) => [x.name, x.color])),
    edit: { type: "select", options: open.map((x) => x.name), value: (t) => typeOf(types, t.type_id)?.name ?? null, save: (t, v) => (typeId(v) ? save(t, "type_id", typeId(v), "row") : Promise.resolve()) },
    fresh: { key: "type_id", to: typeId }, get: (t) => typeOf(types, t.type_id)?.name ?? null, render: (t) => <TypeTag type={typeOf(types, t.type_id)} />,
  }];
  for (const f of fields) {
    if (f.is_off) continue;
    // A value from before the task changed type waits for the old type to come back.
    const has = (t: T) => !f.type_ids.length || f.type_ids.includes(typeOf(types, t.type_id)?.id ?? "");
    const v = (t: T) => (has(t) ? (t.fields?.[f.id] ?? null) : null);
    const put = async (t: T, x: FieldValue) => { if (!has(t)) throw new Error(`Tasks of this type don't have ${f.name}`); return save(t, f.id, x); };
    const head = { key: `f:${f.id}`, label: f.name, hide: o.cards, icon: <FieldIcon own={kindOf(f.kind).icon} size={13} /> };
    const same = { ...head, fresh: { key: f.id } };
    if (f.kind === "choice") {
      const nameOf = (t: T) => f.options.find((x) => x.id === v(t))?.name ?? null, idOf = (x: FieldValue) => f.options.find((y) => y.name === x)?.id ?? null;
      const tones: Record<string, Tone> = Object.fromEntries(f.options.map((x) => [x.name, x.color])), options = f.options.map((x) => x.name);
      out.push({ ...head, type: "select", options, tones, edit: { type: "select", options, value: nameOf, save: (t, x) => put(t, idOf(x)) }, fresh: { key: f.id, to: idOf }, get: nameOf, render: (t) => { const n = nameOf(t); return n ? <Badge tone={tones[n]}>{n}</Badge> : blank; } });
    } else if (f.kind === "choices" || f.kind === "people") {
      const people = f.kind === "people";
      const options = people ? o.people.map((m) => m.label) : f.options.map((x) => x.name);
      const of = (t: T) => ((v(t) ?? []) as string[]).flatMap((id) => (people ? nameIn(o.team, id) : (f.options.find((x) => x.id === id)?.name ?? [])));
      const ids = (x: FieldValue) => names(x).flatMap((n) => (people ? mate(n) : f.options.find((y) => y.name === n)?.id) ?? []);
      out.push({
        ...head, type: "text", edit: { type: "multi_select", options, value: of, save: (t, x) => put(t, none(ids(x))) }, fresh: { key: f.id, edit: { type: "multi_select", options }, to: (x) => none(ids(x)) },
        ...(people ? {} : { tones: Object.fromEntries(f.options.map((x) => [x.name, x.color])) }),
        get: (t) => of(t).join(", ") || null, many: (t) => (of(t).length ? of(t) : [null]),
        render: (t) => (of(t).length ? people ? <Faces who={v(t) as string[]} team={o.team} names /> : <Tags f={f} ids={v(t) as string[]} /> : blank),
        groups: { several: true, options, of, move: (t, from, to) => put(t, none(ids(swapOne(of(t), from, to)))) },
      });
    } else if (f.kind === "formula") {
      const type = answerType(f, fields);
      const answer = (t: T) => (has(t) ? formulaOf(f, t, around) : { value: null, problem: null });
      out.push({
        ...head, type, get: (t) => { const { value } = answer(t); return value === null ? null : typeof value === "object" ? value.day : typeof value === "boolean" ? (value ? "Yes" : "No") : value; },
        render: (t) => { const a = answer(t); const s = answerText(a.value, (d) => day(d) ?? d); return a.problem ? <span className="text-warning" title={a.problem}>Can&apos;t work out</span> : s ? <span className={typeof a.value === "number" ? "tabular-nums" : "wrap-anywhere"}>{s}</span> : blank; },
      });
    } else if (f.kind === "yes") out.push({ ...same, type: "checkbox", edit: { type: "checkbox", value: (t) => v(t) === true, save: (t, x) => put(t, x ? true : null) }, get: (t) => v(t) === true, render: (t) => (v(t) === true ? "Yes" : blank) });
    else if (f.kind === "date") out.push({ ...same, type: "date", edit: { type: "date", value: (t) => v(t) as string | null, save: put }, get: (t) => v(t) as string | null, render: (t) => day(v(t) as string | null) ?? blank });
    else if (f.kind === "rating") out.push({ ...same, type: "number", edit: { type: "rating", config: { max: 5 }, value: (t) => v(t) as number | null, save: put }, get: (t) => v(t) as number | null, render: (t) => (v(t) == null ? blank : <Stars value={v(t) as number} />) });
    else if (f.kind === "number" || f.kind === "slider") out.push({ ...same, type: "number", edit: { type: "number", value: (t) => v(t) as number | null, save: put }, get: (t) => v(t) as number | null, render: (t) => (v(t) == null ? blank : <span className="tabular-nums">{valueText(f, v(t), around.name)}</span>) });
    else out.push({ ...same, type: f.kind === "link" ? "url" : "text", edit: { type: f.kind === "link" ? "url" : "text", value: (t) => v(t) as string | null, save: put }, get: (t) => v(t) as string | null, render: (t) => { const s = v(t) as string | null; return !s ? blank : f.kind === "link" ? <a href={s} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-brand wrap-anywhere hover:underline">{s.replace(/^https?:\/\//, "")}</a> : <span className="wrap-anywhere">{s}</span>; } });
  }
  return out;
}

/** What a formula's answers are, tried out with a value in every field, so its column sorts and filters like one. */
function answerType(f: TaskField, fields: TaskField[]): "number" | "date" | "text" {
  const known = new Map<string, ReturnType<typeof work>>();
  const of = (key: string, deep = 0): ReturnType<typeof work> => {
    const was = known.get(key);
    if (was !== undefined) return was;
    const v = one(key, deep);
    known.set(key, v);
    return v;
  };
  const one = (key: string, deep: number): ReturnType<typeof work> => {
    if (["start", "due", "created", "done"].includes(key)) return { day: "2030-01-01" };
    if (key === "estimate") return 1;
    const g = fields.find((x) => x.id === key);
    if (g?.kind === "formula" && deep < 10) return work(g.formula, (k) => of(k, deep + 1), "2030-01-01");
    return g?.kind === "date" ? { day: "2030-01-01" } : g?.kind === "yes" ? true : g && ["number", "rating", "slider"].includes(g.kind) ? 1 : "a";
  };
  try { const v = work(f.formula, of, "2030-01-01"); return typeof v === "number" ? "number" : typeof v === "object" && v ? "date" : "text"; } catch { return "text"; }
}
