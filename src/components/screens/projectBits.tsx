"use client";

import { useState } from "react";
import { Building, Folder, Lock, Tag } from "../Icons";
import { Modal } from "../Overlay";
import { RecordPicker, type RecordName } from "../Records";
import { Button, ErrorNote, Field, Input, must, Switch, useApp } from "../ui";
import { share, type ProjectStatus, type State, type Tone } from "@/lib/projects";
import { todayIn } from "@/lib/quotes";
import { withRetry } from "@/lib/retry";
import { saveError } from "./shared";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Project = {
  id: string; name: string; key: string; description: string; company_id: string | null; lead_id: string | null; color: Tone; status: ProjectStatus; private: boolean; default_assignee: string | null;
  start_on: string | null; due_on: string | null; archived_at: string | null; board_position: number | null; created_at: string; companies: RecordName | null;
};
export const PROJECT = "id, name, key, description, company_id, lead_id, color, status, private, default_assignee, start_on, due_on, archived_at, board_position, created_at, companies(id, name)";
export type Progress = { project_id: string; total: number; done: number; late: number };

export const loadProgress = async (sb: SupabaseClient, ws: { id: string; timezone: string }) =>
  new Map((must(await sb.rpc("project_progress", { p_ws: ws.id, p_today: todayIn(ws.timezone) })) as Progress[]).map((p) => [p.project_id, p]));
export const loadStates = async (sb: SupabaseClient, project: string) => must(await sb.from("project_states").select("id, name, kind, position").eq("project_id", project).order("position")) as State[];

const INK: Record<Tone, string> = { gray: "text-muted", brand: "text-signal", violet: "text-violet", green: "text-success", amber: "text-warning", red: "text-danger", turquoise: "text-turquoise", sky: "text-sky", pink: "text-pink", yellow: "text-yellow" };
/** A project's folder in its color, with a lock when it's private. */
export const ProjectIcon = ({ project, size = 14 }: { project: { color: Tone; private?: boolean }; size?: number }) => (project.private ? <Lock size={size} className={`shrink-0 ${INK[project.color]}`} aria-label="Private" /> : <Folder size={size} className={`shrink-0 ${INK[project.color]}`} />);

export function ProgressBar({ p }: { p: { done: number; total: number } | undefined }) {
  if (!p?.total) return <span className="text-faint">No tasks</span>;
  return (
    <span className="flex items-center gap-2.5">
      <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-hover" role="img" aria-label={`${share(p.done, p.total)}% done`}>
        <span className="block h-full rounded-full bg-signal" style={{ width: `${share(p.done, p.total)}%` }} />
      </span>
      <span className="whitespace-nowrap text-muted tabular-nums">{p.done} of {p.total}</span>
    </span>
  );
}

/** `client` fills in the client already open. */
export function NewProject({ client, onClose, onMade }: { client?: RecordName; onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws } = useApp();
  const [name, setName] = useState("");
  const [company, setCompany] = useState<RecordName | null>(client ?? null);
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    if (busy) return;
    if (!name.trim()) return setError("Name required");
    setBusy(true);
    setError("");
    // Not tried again after a lost answer: that could make it twice.
    const { data, error: e } = await sb.rpc("project_create", { p_ws: ws.id, p_name: name.trim(), p_company: company?.id ?? null, p_private: closed });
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
        <span className="block text-[12px] text-muted">Visible only to its members, owners and admins</span>
      </span>
    </div>
  );
}

/** Saves one value of a project. */
export const saveProject = (sb: SupabaseClient, id: string, key: string, value: unknown) => withRetry(() => sb.rpc("update_record", { p_type: "project", p_id: id, p_key: key, p_value: value }));
