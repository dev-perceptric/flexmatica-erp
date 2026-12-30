"use client";

import { useState } from "react";
import { askConfirm } from "../Dialogs";
import { EditableField } from "../EditableField";
import { ArrowDown, ArrowUp, Plus, Trash } from "../Icons";
import { countOf } from "../ListTools";
import { Sheet } from "../Overlay";
import { FieldGroup } from "../RecordBits";
import { RecordPicker } from "../Records";
import { Select } from "../Select";
import { Avatar, Button, Dot, ErrorNote, IconButton, inputClass, must, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { isClosed, KINDS, PROJECT_STATUSES, projectStatusOf, stateTones, statesProblem, type Mate, type State, type StateDraft, type Tone } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { ProjectLabels } from "./ProjectLabels";
import { PrivateSwitch, type Project } from "./projectBits";
import { LinkField } from "./RecordSheet";
import { useSaveField } from "./shared";
import { nameIn, type Task } from "./taskBits";

const COLORS: { value: Tone; label: string }[] = [
  { value: "sky", label: "Blue" }, { value: "violet", label: "Violet" }, { value: "green", label: "Green" }, { value: "amber", label: "Orange" }, { value: "pink", label: "Pink" },
  { value: "turquoise", label: "Turquoise" }, { value: "yellow", label: "Yellow" }, { value: "red", label: "Red" }, { value: "gray", label: "Gray" },
];

/** A project's details, members and columns. Its lead, owners and admins change them, and everyone else reads them. */
export function ProjectSettings({ project: p, states, tasks, manages, team, people, onClose, onChanged }: { project: Project; states: State[]; tasks: Task[]; manages: boolean; team: Mate[]; people: Mate[]; onClose: () => void; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const save = useSaveField("project", p.id, onChanged);
  const [error, setError] = useState("");
  const pick = <T extends string>(label: string, key: string, options: { value: T; label: string }[], value: T) => (
    <EditableField wrap label={label} fieldKey={key} type="select" required readOnly={!manages} options={options.map((o) => o.label)} value={options.find((o) => o.value === value)?.label ?? null} onSave={async (v) => { const to = options.find((o) => o.label === v)?.value; return to ? save(key, to) : false; }} />
  );
  const keySave = async (v: unknown) => {
    const key = String(v ?? "").trim().toUpperCase();
    setError("");
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(key)) { setError("A key has 2 to 10 letters and numbers, and starts with a letter"); return false; }
    const { error: e } = await withRetry(() => sb.rpc("update_record", { p_type: "project", p_id: p.id, p_key: "key", p_value: key }));
    if (e) { setError(e.message.includes("projects_workspace_id_key_key") ? "Another project uses this key" : plainError(e.message, "Couldn't save")); return false; }
    onChanged();
    return true;
  };
  return (
    <Sheet open over label="Project settings" title={manages ? "Project settings" : "Project details"} onClose={onClose}>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <FieldGroup id="project:general" title="General">
          <EditableField wrap required label="Name" fieldKey="name" type="text" readOnly={!manages} value={p.name} onSave={(v) => save("name", v)} />
          <EditableField wrap required label="Key" fieldKey="key" type="text" readOnly={!manages} value={p.key} onSave={keySave} />
          <LinkField name="company_id" label="Client">
            {manages ? <RecordPicker plain sb={sb} wsId={ws.id} type="company" value={p.companies} onChange={(r) => void save("company_id", r?.id ?? null)} placeholder="None" /> : <span className="flex min-h-8 items-center px-1 text-[13px]">{p.companies?.name ?? "None"}</span>}
          </LinkField>
          <EditableField wrap label="Lead" fieldKey="owner_id" type="user" readOnly={!manages} people={team} value={p.lead_id} onSave={(v) => save("lead_id", v)} />
          <EditableField wrap label="New tasks go to" fieldKey="default_assignee" type="user" readOnly={!manages} people={people} value={p.default_assignee} onSave={(v) => save("default_assignee", v)} />
          {pick("Status", "status", PROJECT_STATUSES, projectStatusOf(p.status).value)}
          {pick("Color", "color", COLORS, p.color)}
          <EditableField wrap label="Start date" fieldKey="start_on" type="date" readOnly={!manages} value={p.start_on} onSave={(v) => save("start_on", v)} />
          <EditableField wrap label="Due date" fieldKey="due_on" type="date" readOnly={!manages} value={p.due_on} onSave={(v) => save("due_on", v)} />
          <EditableField wrap label="Description" fieldKey="description" type="long_text" readOnly={!manages} value={p.description || null} onSave={(v) => save("description", v)} />
          {error ? <div className="px-2 pt-1"><ErrorNote message={error} /></div> : null}
        </FieldGroup>
        <Members project={p} manages={manages} team={team} onPrivate={(v) => void save("private", v)} onChanged={onChanged} />
        {manages ? <ProjectLabels project={p.id} colors={COLORS} onChanged={onChanged} /> : null}
        {manages ? <Columns project={p.id} states={states} tasks={tasks} onChanged={onChanged} /> : null}
      </div>
    </Sheet>
  );
}

function Members({ project: p, manages, team, onPrivate, onChanged }: { project: Project; manages: boolean; team: Mate[]; onPrivate: (v: boolean) => void; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const list = useLoad(async () => (must(await sb.from("project_members").select("user_id").eq("project_id", p.id).order("created_at")) as { user_id: string }[]).map((m) => m.user_id), `project-members:${p.id}:${p.private}`);
  const members = list.data ?? [];
  const rest = team.filter((m) => !members.includes(m.value));
  async function put(run: () => PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await withRetry(run);
    if (error) return notify(plainError(error.message, "Couldn't save"));
    list.reload();
    onChanged();
  }
  return (
    <FieldGroup id="project:members" title="Members" count={members.length || undefined}>
      <div className="space-y-3 px-2 pt-1">
        <PrivateSwitch on={p.private} disabled={!manages} onChange={onPrivate} />
        {list.error ? <ErrorNote message={list.error} /> : null}
        <ul className="divide-y divide-line-light">
          {members.map((id) => (
            <li key={id} className="flex min-h-10 items-center gap-2.5 text-[13px]">
              <Avatar label={nameIn(team, id)} size={20} />
              <span className="min-w-0 flex-1 wrap-anywhere">{nameIn(team, id)}</span>
              {id === p.lead_id ? <span className="text-[12px] text-muted">Lead</span> : null}
              {manages ? <IconButton label={`Remove ${nameIn(team, id)}`} align="end" className="size-7 hover:!text-danger" onClick={() => void put(() => sb.from("project_members").delete().eq("project_id", p.id).eq("user_id", id))}><Trash size={13} /></IconButton> : null}
            </li>
          ))}
        </ul>
        {manages && rest.length ? <Select key={members.length} ariaLabel="Add member" placeholder="Add member" value="" onChange={(id) => void (id && put(() => sb.from("project_members").upsert({ project_id: p.id, workspace_id: ws.id, user_id: id }, { onConflict: "project_id,user_id", ignoreDuplicates: true })))} options={rest.map((m) => ({ value: m.value, label: m.label }))} /> : null}
      </div>
    </FieldGroup>
  );
}

function Columns({ project, states, tasks, onChanged }: { project: string; states: State[]; tasks: Task[]; onChanged: () => void }) {
  const { sb } = useApp();
  const [rows, setRows] = useState<(StateDraft & { row: string })[]>(() => states.map((s) => ({ id: s.id, name: s.name, kind: s.kind, row: s.id })));
  // The columns as they were when this opened: one added by someone else since isn't removed.
  const [was, setWas] = useState(() => states.map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plain = (list: StateDraft[]) => JSON.stringify(list.map((r) => [r.id, r.name.trim(), r.kind]));
  const dirty = plain(rows) !== plain(states);
  const edit = (row: string, patch: Partial<StateDraft>) => setRows(rows.map((r) => (r.row === row ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => { const next = [...rows]; const [r] = next.splice(i, 1); next.splice(i + by, 0, r!); setRows(next); };
  async function save() {
    const bad = statesProblem(rows);
    setError(bad ?? "");
    if (bad || busy) return;
    const gone = states.filter((s) => was.includes(s.id) && !rows.some((r) => r.id === s.id));
    const n = tasks.filter((t) => gone.some((s) => s.id === t.state_id)).length;
    if (n && !(await askConfirm(`Remove ${countOf(gone.length, "columns")} with ${countOf(n, "tasks")}?`, { body: "The tasks move to another column of the same type, or to the closest one.", ok: "Remove", danger: true }))) return;
    setBusy(true);
    // Not tried again after a lost answer: a new column could be added twice.
    const { error: e } = await sb.rpc("project_states_save", { p_project: project, p_states: rows.map((r) => ({ ...(r.id ? { id: r.id } : {}), name: r.name.trim(), kind: r.kind })), p_was: was });
    setBusy(false);
    if (e) { onChanged(); return setError(plainError(e.message, "Couldn't save the columns")); }
    notify("Columns saved");
    onChanged();
    const now = await sb.from("project_states").select("id, name, kind").eq("project_id", project).order("position");
    if (now.data) { setRows((now.data as State[]).map((s) => ({ ...s, row: s.id }))); setWas((now.data as State[]).map((s) => s.id)); }
  }
  const tones = stateTones(rows.map((r, i) => ({ id: r.row, name: r.row, kind: r.kind, position: i })));
  return (
    <FieldGroup id="project:columns" title="Columns" count={rows.length}>
      <div className="space-y-2 px-2 pt-1">
        <p className="text-[12px] text-muted">The type tells Flexmatica which tasks are open and which are done.</p>
        {rows.map((r, i) => (
          <div key={r.row} className="flex flex-wrap items-center gap-2 border-b border-line-light pb-2">
            <Dot tone={tones[r.row]!} />
            <input value={r.name} maxLength={60} onChange={(e) => edit(r.row, { name: e.target.value })} aria-label={`Column ${i + 1}`} className={`${inputClass} !w-auto min-w-24 flex-1`} />
            <Select className="!w-32" ariaLabel={`Type of ${r.name || `column ${i + 1}`}`} value={r.kind} onChange={(kind) => edit(r.row, { kind })} options={KINDS.map((k) => ({ value: k.value, label: k.label }))} />
            <span className="flex">
              <IconButton label="Move up" className="size-7" disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={13} /></IconButton>
              <IconButton label="Move down" className="size-7" disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></IconButton>
              <IconButton label="Remove column" align="end" className="size-7 hover:!text-danger" disabled={rows.length <= 2} onClick={() => setRows(rows.filter((x) => x.row !== r.row))}><Trash size={13} /></IconButton>
            </span>
          </div>
        ))}
        {error ? <ErrorNote message={error} /> : null}
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          <Button
            variant="ghost"
            disabled={rows.length >= 20}
            onClick={() => {
              // A new column goes in before the finished ones.
              const at = rows.findIndex((r) => isClosed(r.kind));
              const next = [...rows];
              next.splice(at < 0 ? rows.length : at, 0, { name: "", kind: "doing", row: crypto.randomUUID() });
              setRows(next);
            }}
          >
            <Plus size={13} /> Add column
          </Button>
          <Button busy={busy} disabled={!dirty || busy} onClick={() => void save()}>Save columns</Button>
        </div>
      </div>
    </FieldGroup>
  );
}
