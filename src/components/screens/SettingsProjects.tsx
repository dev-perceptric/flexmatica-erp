"use client";

import { useState } from "react";
import { askConfirm } from "../Dialogs";
import { ArrowDown, ArrowUp, CircleDashed, Folder, Plus, Tag, Trash } from "../Icons";
import { Select } from "../Select";
import { Badge, Button, Dot, ErrorNote, IconButton, inputClass, Loading, Section, Switch, useApp } from "../ui";
import { notify } from "../Undo";
import { ABOVE, stagesProblem, stageTones, type Above, type Stage, type StageDraft } from "@/lib/above";
import { PROJECT_STATUSES } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { useProjectLabels, useStages } from "./aboveBits";
import { COLORS } from "./ProjectSettings";
import { Edit } from "./ProjectLabels";

/** What the agency uses above its projects, and its own stages and labels for them. */
export function ProjectsSection() {
  const { stages, ready, reload } = useStages();
  return (
    <>
      <Parts />
      <Section icon={<CircleDashed />} label="Project stages" count={stages.length || undefined}>{ready ? <Stages key={stages.map((s) => s.id).join()} stages={stages} onChanged={reload} /> : <Loading />}</Section>
      <Labels />
    </>
  );
}

function Parts() {
  const { sb, ws } = useApp();
  const [on, setOn] = useState<string[]>(ws.above ?? []);
  const [busy, setBusy] = useState(false);
  async function turn(x: Above, to: boolean) {
    const was = on, now = to ? [...on, x] : on.filter((y) => y !== x);
    setOn(now);
    setBusy(true);
    const { error } = await withRetry(() => sb.from("workspaces").update({ above: now }).eq("id", ws.id));
    // The tabs and the fields on tasks go by this everywhere, so the app starts again.
    if (!error) return window.location.reload();
    setBusy(false);
    setOn(was);
    notify(plainError(error.message, "Couldn't save"));
  }
  return (
    <Section icon={<Folder />} label="Projects">
      <div className="mt-2 space-y-3">
        {ABOVE.map((x) => (
          <div key={x.value} className="flex items-start gap-3">
            <Switch label={x.label} on={on.includes(x.value)} disabled={busy} onChange={(to) => void turn(x.value, to)} />
            <span className="min-w-0 text-[13px]"><span className="block font-medium">{x.label}</span><span className="block text-[12px] text-muted">{x.sub}</span></span>
          </div>
        ))}
        <p className="text-[12px] text-muted">What you turn off stays as it is, and is back when you turn it on again.</p>
      </div>
    </Section>
  );
}

type Row = StageDraft & { row: string };
const rowsOf = (stages: Stage[]): Row[] => stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind, row: s.id }));
function Stages({ stages, onChanged }: { stages: Stage[]; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const [rows, setRows] = useState<Row[]>(() => rowsOf(stages));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plain = (list: StageDraft[]) => JSON.stringify(list.map((r) => [r.id, r.name.trim(), r.kind]));
  const edit = (row: string, patch: Partial<StageDraft>) => setRows(rows.map((r) => (r.row === row ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => { const next = [...rows]; const [r] = next.splice(i, 1); next.splice(i + by, 0, r!); setRows(next); };
  async function put(to: Row[], done: string) {
    if (busy) return;
    setBusy(true);
    // Not tried again after a lost answer: a new stage could be added twice.
    const { error: e } = await sb.rpc("project_stages_save", { p_ws: ws.id, p_stages: to.map((r) => ({ ...(r.id ? { id: r.id } : {}), name: r.name.trim(), kind: r.kind })), p_was: stages.map((s) => s.id) });
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't save the stages"));
    notify(done);
    onChanged();
  }
  async function save() {
    const bad = stagesProblem(rows);
    setError(bad ?? "");
    if (bad) return;
    const gone = stages.filter((s) => !rows.some((r) => r.id === s.id));
    if (gone.length && !(await askConfirm(`Remove ${gone.map((s) => s.name).join(" and ")}?`, { body: "Projects in it move to another stage of the same type, or to the closest one.", ok: "Remove", danger: true }))) return;
    await put(rows, "Stages saved");
  }
  async function reset() {
    if (await askConfirm("Go back to the four statuses?", { body: "Your own stages go away. Each project keeps its status.", ok: "Remove stages", danger: true })) await put([], "Stages removed");
  }
  if (!rows.length) return (
    <div className="mt-2 space-y-3 text-[13px]">
      <p className="flex flex-wrap gap-1.5">{PROJECT_STATUSES.map((s) => <Badge key={s.value} tone={s.tone}>{s.label}</Badge>)}</p>
      <p className="text-muted">Every project has one of these four statuses. You can use your own stages instead, like Kickoff, Design and Review.</p>
      <Button variant="ghost" onClick={() => setRows(PROJECT_STATUSES.map((s) => ({ name: s.label, kind: s.value, row: s.value })))}><Plus size={13} /> Use your own stages</Button>
    </div>
  );
  const tones = stageTones(rows.map((r, i) => ({ id: r.row, name: r.name, kind: r.kind, position: i })));
  return (
    <div className="mt-2 space-y-2">
      <p className="text-[12px] text-muted">The type tells Flexmatica which projects are running and which are finished.</p>
      {rows.map((r, i) => (
        <div key={r.row} className="flex flex-wrap items-center gap-2 border-b border-line-light pb-2">
          <Dot tone={tones.get(r.row)!} />
          <input value={r.name} maxLength={60} onChange={(e) => edit(r.row, { name: e.target.value })} aria-label={`Stage ${i + 1}`} className={`${inputClass} !w-auto min-w-32 flex-1`} />
          <Select className="!w-36" ariaLabel={`Type of ${r.name || `stage ${i + 1}`}`} value={r.kind} onChange={(kind) => edit(r.row, { kind })} options={PROJECT_STATUSES.map((s) => ({ value: s.value, label: s.label }))} />
          <span className="flex">
            <IconButton label="Move up" className="size-7" disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={13} /></IconButton>
            <IconButton label="Move down" className="size-7" disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></IconButton>
            <IconButton label="Remove stage" align="end" className="size-7 hover:!text-danger" disabled={rows.length <= 2} onClick={() => setRows(rows.filter((x) => x.row !== r.row))}><Trash size={13} /></IconButton>
          </span>
        </div>
      ))}
      {error ? <ErrorNote message={error} /> : null}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button variant="ghost" disabled={rows.length >= 20} onClick={() => { const at = rows.findIndex((r) => r.kind === "done"), next = [...rows]; next.splice(at < 0 ? rows.length : at, 0, { name: "", kind: "active", row: crypto.randomUUID() }); setRows(next); }}><Plus size={13} /> Add stage</Button>
        <span className="ml-auto flex gap-2">
          {stages.length ? <Button variant="ghost" disabled={busy} onClick={() => void reset()}>Remove stages</Button> : <Button variant="ghost" onClick={() => setRows([])}>Cancel</Button>}
          <Button busy={busy} disabled={busy || plain(rows) === plain(stages)} onClick={() => void save()}>Save stages</Button>
        </span>
      </div>
    </div>
  );
}

function Labels() {
  const { sb, ws } = useApp();
  const labels = useProjectLabels();
  const [name, setName] = useState("");
  async function put(run: () => PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await withRetry(run);
    if (error) notify(plainError(error.message, "Couldn't save"));
    labels.reload();
    return !error;
  }
  const save = (l: { id?: string; name: string; color?: string }) => put(() => sb.rpc("project_label_save", { p_ws: ws.id, p_name: l.name, p_color: l.color ?? null, p_id: l.id ?? null }));
  return (
    <Section icon={<Tag />} label="Project labels" count={labels.rows.length || undefined}>
      <div className="mt-2 space-y-2">
        <p className="text-[12px] text-muted">For the list of projects, like Website or Retainer. Labels of tasks are in each project&apos;s own settings.</p>
        {labels.rows.map((l) => (
          <div key={l.id} className="flex flex-wrap items-center gap-2 border-b border-line-light pb-2">
            <Edit label={`Name of ${l.name}`} value={l.name} required onSave={(v) => save({ ...l, name: v })} />
            <Select key={l.color} className="!w-32" ariaLabel={`Color of ${l.name}`} value={l.color} onChange={(color) => void save({ ...l, color })} options={COLORS} />
            <span className="flex items-center"><Badge tone={l.color}>{l.name}</Badge><IconButton label={`Delete ${l.name}`} align="end" className="size-7 hover:!text-danger" onClick={() => void askConfirm(`Delete the label “${l.name}”?`, { body: "It's taken off every project that has it.", ok: "Delete", danger: true }).then((yes) => yes && put(() => sb.rpc("project_label_remove", { p_id: l.id })))}><Trash size={13} /></IconButton></span>
          </div>
        ))}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save({ name: name.trim() }).then((ok) => ok && setName("")); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="New label" aria-label="New label" className={`${inputClass} flex-1`} />
          <Button type="submit" variant="ghost" disabled={!name.trim()}><Plus size={13} /> Add label</Button>
        </form>
      </div>
    </Section>
  );
}
