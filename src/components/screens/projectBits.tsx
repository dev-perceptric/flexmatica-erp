"use client";

import { useState } from "react";
import { Building, Calendar, Folder, Lock, Tag, Templates, Users } from "../Icons";
import { Modal } from "../Overlay";
import { RecordPicker, type RecordName } from "../Records";
import { Select } from "../Select";
import { Button, ErrorNote, Field, Input, must, Switch, useApp, useLoad } from "../ui";
import { share, type Priority, type ProjectStatus, type Tone } from "@/lib/projects";
import type { Every, Part, Unit } from "@/lib/planning";
import type { FlowState } from "@/lib/rules";
import { todayIn } from "@/lib/quotes";
import { withRetry } from "@/lib/retry";
import { saveError } from "./shared";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Project = {
  id: string; name: string; key: string; description: string; company_id: string | null; lead_id: string | null; color: Tone; status: ProjectStatus; stage_id: string | null; priority: Priority; labels: string[]; private: boolean; default_assignee: string | null;
  start_on: string | null; due_on: string | null; archived_at: string | null; board_position: number | null; created_at: string; companies: RecordName | null;
  parts: Part[]; archive_after: number | null; close_after: number | null; close_to: string | null; estimate_in: Unit; billable: boolean; cycle_every: Every | null; cycle_from: string | null; cycle_roll: boolean;
  project_shares?: { is_on: boolean }[]; project_guests?: { id: string }[];
};
/** Whether someone outside the agency can see what's shared in it. */
export const hasClient = (p: Pick<Project, "project_shares" | "project_guests"> | null | undefined) => !!p?.project_shares?.some((s) => s.is_on) || !!p?.project_guests?.length;
export const PROJECT = "id, name, key, description, company_id, lead_id, color, status, stage_id, priority, labels, private, default_assignee, start_on, due_on, archived_at, board_position, created_at, companies(id, name), parts, archive_after, close_after, close_to, estimate_in, billable, cycle_every, cycle_from, cycle_roll, project_shares(is_on), project_guests(id)";
export type Progress = { project_id: string; total: number; done: number; late: number };

export const loadProgress = async (sb: SupabaseClient, ws: { id: string; timezone: string }) =>
  new Map((must(await sb.rpc("project_progress", { p_ws: ws.id, p_today: todayIn(ws.timezone) })) as Progress[]).map((p) => [p.project_id, p]));
export const loadStates = async (sb: SupabaseClient, project: string) => must(await sb.from("project_states").select("id, name, kind, position, no_new, moves, yes_to, no_to, approvers").eq("project_id", project).order("position")) as FlowState[];

const INK: Record<Tone, string> = { gray: "text-muted", brand: "text-signal", violet: "text-violet", green: "text-success", amber: "text-warning", red: "text-danger", turquoise: "text-turquoise", sky: "text-sky", pink: "text-pink", yellow: "text-yellow" };
/** A project's folder in its color, with a lock when it's private. */
export const ProjectIcon = ({ project, size = 14 }: { project: { color: Tone; private?: boolean }; size?: number }) => (project.private ? <Lock size={size} className={`shrink-0 ${INK[project.color]}`} aria-label="Private" /> : <Folder size={size} className={`shrink-0 ${INK[project.color]}`} />);
/** A team in its color. */
export const TeamIcon = ({ team, size = 14 }: { team: { color: Tone }; size?: number }) => <Users size={size} className={`shrink-0 ${INK[team.color]}`} />;

export function ProgressBar({ p }: { p: { done: number; total: number } | undefined }) {
  if (!p?.total) return <span className="text-faint">No tasks</span>;
  return (
    <span className="flex items-center gap-2.5">
      <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-round bg-hover" role="img" aria-label={`${share(p.done, p.total)}% done`}>
        <span className="block h-full rounded-round bg-signal" style={{ width: `${share(p.done, p.total)}%` }} />
      </span>
      <span className="whitespace-nowrap text-muted tabular-nums">{p.done} of {p.total}</span>
    </span>
  );
}

/** `client` fills in the client already open, `from` what it starts as: `template:<id>` or `copy:<id>`. */
export function NewProject({ client, from: start = "", onClose, onMade }: { client?: RecordName; from?: string; onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws } = useApp();
  const [name, setName] = useState("");
  const [company, setCompany] = useState<RecordName | null>(client ?? null);
  // Until someone picks, a copy of a private project is private too.
  const [picked, setClosed] = useState<boolean | null>(null);
  const [from, setFrom] = useState(start);
  const [first, setFirst] = useState(() => todayIn(ws.timezone));
  const [tasks, setTasks] = useState(true);
  const starts = useLoad(async () => {
    const [templates, projects] = await Promise.all([sb.from("project_templates").select("id, name").eq("workspace_id", ws.id).order("name"), sb.from("projects").select("id, name, private").eq("workspace_id", ws.id).is("archived_at", null).order("name").limit(1000)]);
    return { templates: must(templates) as RecordName[], projects: must(projects) as (RecordName & { private: boolean })[] };
  }, `${ws.id}:project-starts`);
  const [kind, which] = from.split(":");
  const closed = picked ?? (kind === "copy" && !!starts.data?.projects.find((p) => p.id === which)?.private);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    if (busy) return;
    if (!name.trim()) return setError("Name required");
    setBusy(true);
    setError("");
    // Not tried again after a lost answer: that could make it twice.
    const { data, error: e } = await sb.rpc("project_make", { p_ws: ws.id, p_name: name.trim(), p_company: company?.id ?? null, p_private: closed, p_template: kind === "template" ? which : null, p_copy: kind === "copy" ? which : null, p_start: from && first ? first : null, p_tasks: tasks });
    if (!e) return onMade(data as string);
    setError(saveError(e.message));
    setBusy(false);
  }
  return (
    <Modal
      title="New project"
      onClose={onClose}
      submit
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button busy={busy} onClick={() => void add()}>Create</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name">
          <Input aria-label="Name" autoFocus maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field icon={<Building />} label="Client (optional)">
          <RecordPicker sb={sb} wsId={ws.id} type="company" value={company} onChange={setCompany} placeholder="Client name" />
        </Field>
        {starts.data && (starts.data.templates.length || starts.data.projects.length) ? (
          <Field icon={<Templates />} label="Start from">
            <Select ariaLabel="Start from" value={from} onChange={setFrom} options={[{ value: "", label: "An empty project" }, ...starts.data.templates.map((t) => ({ value: `template:${t.id}`, label: t.name, hint: "Template" })), ...starts.data.projects.map((t) => ({ value: `copy:${t.id}`, label: t.name, hint: "Copy" }))]} />
          </Field>
        ) : null}
        {from ? <Field icon={<Calendar />} label="Start date"><Input aria-label="Start date" type="date" value={first} onChange={(e) => setFirst(e.target.value)} /></Field> : null}
        {from ? <p className="text-[12px] text-muted">Every other date moves along with it.</p> : null}
        {kind === "copy" ? <label className="flex items-center gap-2 text-[13px]"><Switch label="Copy its tasks" on={tasks} onChange={setTasks} /> Copy its tasks</label> : null}
        <PrivateSwitch on={closed} onChange={setClosed} />
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

export function PrivateSwitch({ on, disabled, onChange }: { on: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3">
      <Switch label="Private" on={on} disabled={disabled} onChange={onChange} />
      <span className="min-w-0 text-[13px]">
        <span className="block font-medium">Private</span>
        <span className="block text-[12px] text-muted">Visible only to its members, linked teams, owners and admins</span>
      </span>
    </div>
  );
}

/** Saves one value of a project. */
export const saveProject = (sb: SupabaseClient, id: string, key: string, value: unknown) => withRetry(() => sb.rpc("update_record", { p_type: "project", p_id: id, p_key: key, p_value: value }));
