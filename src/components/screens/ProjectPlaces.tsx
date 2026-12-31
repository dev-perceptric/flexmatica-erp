"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlignLeft, CalendarSync, Folder, MoreHorizontal, Pencil, Plus, Rocket, Tag, Target, Templates, Trash, Users } from "../Icons";
import { countOf } from "../ListTools";
import { Modal } from "../Overlay";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { useTeamChoices } from "../FieldColumns";
import { Button, Empty, ErrorNote, Field, Input, Loading, must, Page, Switch, TabNav, TextArea, timeAgo, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { fmtDay } from "@/lib/format";
import { daysLeft, type Cycle, type Planned } from "@/lib/planning";
import { ABOVE, type Above } from "@/lib/above";
import { plainError } from "@/lib/retry";
import { CYCLE, useToday } from "./planBits";
import { NewProject, ProgressBar, ProjectIcon, type Project } from "./projectBits";
import { saveError } from "./shared";
import { nameIn } from "./taskBits";

// Beside the list of projects: every running cycle, and the templates to start a project from.

type Tab = "all" | "cycles" | "templates" | Above;
export function ProjectTabs({ value }: { value: Tab }) {
  const router = useRouter();
  const { ws } = useApp();
  const ICON: Record<Above, React.ReactNode> = { goals: <Target />, releases: <Rocket />, teams: <Users /> };
  return <TabNav<Tab> look="line" label="Projects" value={value} onChange={(v) => router.push(v === "all" ? "/projects" : `/projects/${v}`)} tabs={[{ value: "all", label: "All projects", icon: <Folder /> }, ...ABOVE.filter((a) => a.value === value || ws.above?.includes(a.value)).map((a) => ({ value: a.value, label: a.label, icon: ICON[a.value] })), { value: "cycles", label: "Running cycles", icon: <CalendarSync /> }, { value: "templates", label: "Templates", icon: <Templates /> }]} />;
}

type Row = Cycle & { projects: Pick<Project, "id" | "name" | "color" | "private" | "archived_at" | "parts"> };
export function RunningCycles() {
  const { sb, ws } = useApp();
  const today = useToday();
  const list = useLoad(async () => {
    const [cycles, progress] = await Promise.all([
      sb.from("cycles").select(`${CYCLE}, projects!inner(id, name, color, private, archived_at, parts)`).eq("workspace_id", ws.id).is("ended_at", null).lte("start_on", today).is("projects.archived_at", null).contains("projects.parts", ["cycles"]).order("end_on").order("id").limit(500),
      sb.rpc("plan_progress", { p_ws: ws.id }),
    ]);
    return { rows: must(cycles) as unknown as Row[], progress: new Map((must(progress) as Planned[]).map((p) => [p.id, p])) };
  }, `${ws.id}:running:${today}`, `scr:${ws.id}:running`);
  return (
    <Page icon={<Folder size={14} />} title="Projects" flush tabs={<ProjectTabs value="cycles" />}>
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : !list.data ? <Loading shape="table" /> : !list.data.rows.length ? (
        <Empty figure="format" title="No running cycles">Turn on Cycles in a project&apos;s settings, and the one that&apos;s running appears here.</Empty>
      ) : (
        <ul className="divide-y divide-line-light">
          {list.data.rows.map((c) => {
            const p = list.data!.progress.get(c.id);
            return (
              <li key={c.id}>
                <Link href={`/projects/${c.projects.id}/cycles`} className="flex min-h-12 flex-wrap items-center gap-x-5 gap-y-1 px-(--gutter) py-2 text-[13px] hover:bg-hover">
                  <span className="flex min-w-0 flex-1 basis-56 items-center gap-2"><ProjectIcon project={c.projects} /><span className="min-w-0"><span className="block font-medium wrap-anywhere">{c.projects.name}</span><span className="block text-[12px] text-muted wrap-anywhere">{c.name}</span></span></span>
                  <span className="text-muted">{fmtDay(c.start_on)} to {fmtDay(c.end_on)}</span>
                  <span className="w-24">{daysLeft(c.end_on, today)}</span>
                  <span className="w-20">{p?.late ? <span className="text-danger">{p.late} overdue</span> : null}</span>
                  <span className="w-40 text-[12px]"><ProgressBar p={p} /></span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}

export type ProjectTemplate = { id: string; name: string; about: string; tasks: number; created_by: string | null; saved_at: string };
export function useProjectTemplates() {
  const { sb, ws } = useApp();
  return useLoad(async () => must(await sb.from("project_templates").select("id, name, about, tasks, created_by, saved_at").eq("workspace_id", ws.id).order("name")) as ProjectTemplate[], `${ws.id}:project-templates`, `scr:${ws.id}:project-templates`);
}

export function ProjectTemplates() {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const team = useTeamChoices(sb, ws.id);
  const list = useProjectTemplates();
  const [using, setUsing] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProjectTemplate | null>(null);
  const rows = list.data?.filter((t) => !hidden.has(t.id));
  const remove = (t: ProjectTemplate) => deleteLater(`Deleted ${t.name}`, [t.id], async () => { const { error } = await sb.from("project_templates").delete().eq("id", t.id); if (error) throw new Error(error.message); }, list.reload);
  return (
    <Page icon={<Folder size={14} />} title="Projects" flush tabs={<ProjectTabs value="templates" />}>
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : !rows ? <Loading shape="table" /> : !rows.length ? (
        <Empty figure="format" title="No templates yet" action={<Button onClick={() => router.push("/projects")}><Folder size={14} /> All projects</Button>}>Open a project, then choose Save as template from its menu.</Empty>
      ) : (
        <ul className="divide-y divide-line-light">
          {rows.map((t) => (
            <li key={t.id} className="relative flex min-h-12 flex-wrap items-center gap-x-5 gap-y-1 py-2 pr-[calc(var(--gutter)+40px)] pl-(--gutter) text-[13px]">
              <span className="min-w-0 flex-1 basis-56"><span className="block font-medium wrap-anywhere">{t.name}</span>{t.about ? <span className="block text-[12px] text-muted wrap-anywhere">{t.about}</span> : null}</span>
              <span className="text-muted">{t.tasks ? countOf(t.tasks, "tasks") : "No tasks"}</span>
              <span className="text-[12px] text-faint">Saved by {nameIn(team, t.created_by)}, {timeAgo(t.saved_at)}</span>
              <Button variant="ghost" onClick={() => setUsing(t.id)}><Plus size={13} /> New project</Button>
              {t.created_by === session.user.id || ws.role !== "member" ? <span className="absolute top-2 right-(--gutter)"><Menu label={`Actions for ${t.name}`} icon={<MoreHorizontal size={16} />} items={[{ label: "Edit", icon: <Pencil size={14} />, onClick: () => setEditing(t) }, { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => remove(t) }]} /></span> : null}
            </li>
          ))}
        </ul>
      )}
      {using ? <NewProject from={`template:${using}`} onClose={() => setUsing(null)} onMade={(id) => router.push(`/projects/${id}`)} /> : null}
      {editing ? <EditTemplate t={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); list.reload(); }} /> : null}
    </Page>
  );
}

function EditTemplate({ t, onClose, onDone }: { t: ProjectTemplate; onClose: () => void; onDone: () => void }) {
  const { sb } = useApp();
  const [v, setV] = useState({ name: t.name, about: t.about });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!v.name.trim()) return setError("Name required");
    setBusy(true);
    const { error: e } = await sb.from("project_templates").update({ name: v.name.trim(), about: v.about.trim() }).eq("id", t.id);
    setBusy(false);
    if (e) return setError(e.message.includes("project_templates_name") ? "Another template has this name" : saveError(e.message));
    onDone();
  }
  return (
    <Modal title="Edit template" submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name"><Input aria-label="Name" autoFocus maxLength={120} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field icon={<AlignLeft />} label="Description (optional)"><TextArea aria-label="Description" rows={3} maxLength={1000} value={v.about} onChange={(e) => setV({ ...v, about: e.target.value })} /></Field>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** Keeps a project as a template, new or in place of one that's there. */
export function SaveProjectTemplate({ project, onClose }: { project: Pick<Project, "id" | "name">; onClose: () => void }) {
  const { sb, ws, session } = useApp();
  const list = useProjectTemplates();
  const mine = list.data?.filter((t) => t.created_by === session.user.id || ws.role !== "member") ?? [];
  const [v, setV] = useState({ id: "", name: project.name, about: "", tasks: true });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    const { error: e } = await sb.rpc("project_template_save", { p_project: project.id, p_name: v.name, p_about: v.about, p_tasks: v.tasks, p_id: v.id || null });
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't save the template"));
    notify("Template saved");
    onClose();
  }
  return (
    <Modal title="Save as template" submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save template</Button></>}>
      <div className="space-y-4">
        {mine.length ? <Field icon={<Templates />} label="Template"><Select ariaLabel="Template" value={v.id} onChange={(id) => { const t = mine.find((x) => x.id === id); setV({ ...v, id, name: t?.name ?? project.name, about: t?.about ?? "" }); }} options={[{ value: "", label: "New template" }, ...mine.map((t) => ({ value: t.id, label: `Replace ${t.name}` }))]} /></Field> : null}
        <Field icon={<Tag />} label="Name"><Input aria-label="Name" autoFocus maxLength={120} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field icon={<AlignLeft />} label="Description (optional)"><TextArea aria-label="Description" rows={2} maxLength={1000} value={v.about} onChange={(e) => setV({ ...v, about: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-[13px]"><Switch label="Include its tasks" on={v.tasks} onChange={(tasks) => setV({ ...v, tasks })} /> Include its tasks</label>
        <p className="text-[12px] text-muted">Everyone on your team can use it{v.tasks ? " and see the tasks in it" : ""}. Columns, labels, planning and task templates always come along. Comments, files and pictures don&apos;t.</p>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
