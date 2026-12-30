"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { boardPlacer } from "../boardBits";
import { listSaver, useTeamChoices } from "../FieldColumns";
import { Activity, Archive, Calendar, CheckSquare, CircleDashed, Folder, Hash, MoreHorizontal, Plus, User } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Menu } from "../RecordBits";
import { allRows, deleteRecords } from "../Records";
import { Avatar, Badge, Button, Empty, ErrorNote, Loading, must, Page, timeAgo, useApp, useLoad } from "../ui";
import { deleteLater, useHidden } from "../Undo";
import { PROJECT_STATUSES, projectStatusOf, share } from "@/lib/projects";
import { healthOf, HEALTHS } from "@/lib/planning";
import { todayIn } from "@/lib/quotes";
import { HealthTag } from "./planBits";
import { ProjectTabs } from "./ProjectPlaces";
import { loadProgress, NewProject, ProgressBar, PROJECT, ProjectIcon, type Project } from "./projectBits";
import { blank, day, useClientColumn } from "./shared";
import { Due } from "./taskBits";

export function ProjectsScreen() {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [archived, setArchived] = useState(false);
  const list = useLoad(() => allRows<Project>((a, b) => sb.from("projects").select(PROJECT).eq("workspace_id", ws.id).order("created_at", { ascending: false }).order("id").range(a, b)), `${ws.id}:projects`, `scr:${ws.id}:projects`);
  const progress = useLoad(() => loadProgress(sb, ws), `${ws.id}:progress`, `scr:${ws.id}:progress`);
  const health = useLoad(async () => new Map((must(await sb.rpc("project_health", { p_ws: ws.id })) as { project_id: string; health: string; created_at: string }[]).map((h) => [h.project_id, h])), `${ws.id}:health`, `scr:${ws.id}:health`);
  const team = useTeamChoices(sb, ws.id);
  const save = listSaver<Project>(sb, "project", list);
  const client = useClientColumn(list, save);
  const hidden = useHidden();
  const v = useViews(sb, ws.id, "project", { presets: [{ id: "clients", name: "By client", config: { group: "client" } }, { id: "board", name: "Board", config: { layout: "kanban", board: "status" } }] });
  const today = todayIn(ws.timezone);
  const lead = (p: Project) => team.find((m) => m.value === p.lead_id)?.label ?? null;
  const columns: Column<Project>[] = [
    { key: "name", label: "Project", type: "text", first: true, icon: <Folder size={13} />, get: (p) => p.name, render: (p) => <span className="flex items-center gap-2"><ProjectIcon project={p} /><span className="min-w-0 font-medium wrap-anywhere">{p.name}</span>{p.archived_at ? <Badge>Archived</Badge> : null}</span> },
    { ...client, fresh: undefined },
    {
      key: "status",
      label: "Status",
      type: "select",
      icon: <CircleDashed size={13} />,
      options: PROJECT_STATUSES.map((s) => s.label),
      tones: Object.fromEntries(PROJECT_STATUSES.map((s) => [s.label, s.tone])),
      edit: { type: "select", options: PROJECT_STATUSES.map((s) => s.label), value: (p) => projectStatusOf(p.status).label, save: (p, x) => save(p, "status", PROJECT_STATUSES.find((s) => s.label === x)?.value ?? "active", "row") },
      get: (p) => projectStatusOf(p.status).label,
      render: (p) => <Badge tone={projectStatusOf(p.status).tone}>{projectStatusOf(p.status).label}</Badge>,
    },
    {
      key: "progress",
      label: "Progress",
      type: "number",
      width: 170,
      icon: <CheckSquare size={13} />,
      get: (p) => { const x = progress.data?.get(p.id); return x ? share(x.done, x.total) : null; },
      render: (p) => (progress.data ? <ProgressBar p={progress.data.get(p.id)} /> : blank),
    },
    { key: "health", label: "Health", type: "select", icon: <Activity size={13} />, options: HEALTHS.map((h) => h.label), tones: Object.fromEntries(HEALTHS.map((h) => [h.label, h.tone])), get: (p) => { const h = health.data?.get(p.id); return h ? healthOf(h.health).label : null; }, render: (p) => { const h = health.data?.get(p.id); return h ? <span className="flex flex-wrap items-center gap-1.5"><HealthTag value={h.health} /><span className="text-[12px] text-faint">{timeAgo(h.created_at)}</span></span> : blank; } },
    { key: "late", label: "Overdue tasks", type: "number", hide: true, get: (p) => progress.data?.get(p.id)?.late ?? null, render: (p) => (progress.data?.get(p.id)?.late ? <span className="text-danger tabular-nums">{progress.data.get(p.id)!.late}</span> : blank) },
    {
      key: "lead",
      label: "Lead",
      type: "select",
      icon: <User size={13} />,
      options: team.map((m) => m.label),
      edit: { type: "user", people: team, value: (p) => p.lead_id, save: (p, x) => save(p, "lead_id", x, "row") },
      get: lead,
      render: (p) => (lead(p) ? <span className="flex items-center gap-1.5"><Avatar label={lead(p)!} size={16} /><span className="wrap-anywhere">{lead(p)}</span></span> : blank),
    },
    { key: "due", label: "Due date", type: "date", icon: <Calendar size={13} />, edit: { type: "date", value: (p) => p.due_on, save: (p, x) => save(p, "due_on", x, "row") }, get: (p) => p.due_on, render: (p) => (p.due_on ? <Due due={p.due_on} closed={p.status === "done"} today={today} /> : blank) },
    { key: "start", label: "Start date", type: "date", hide: true, icon: <Calendar size={13} />, edit: { type: "date", value: (p) => p.start_on, save: (p, x) => save(p, "start_on", x, "row") }, get: (p) => p.start_on, render: (p) => day(p.start_on) ?? blank },
    { key: "key", label: "Key", type: "text", hide: true, icon: <Hash size={13} />, get: (p) => p.key, render: (p) => <span className="text-muted">{p.key}</span> },
    { key: "created", label: "Created", type: "date", hide: true, get: (p) => p.created_at, render: (p) => <span className="text-muted">{day(p.created_at)}</span> },
  ];
  const all = list.data?.filter((p) => !hidden.has(p.id) && (archived || !p.archived_at)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const open = (p: { id: string }) => router.push(`/projects/${p.id}`);
  // Only its lead, owners and admins delete a project, so nobody is told it's gone while it isn't.
  const mine = (ids: string[]) => ws.role !== "member" || ids.every((id) => list.data?.find((p) => p.id === id)?.lead_id === session.user.id);
  const button = <Button onClick={() => setAdding(true)}><Plus size={14} /> New project</Button>;
  return (
    <Page
      icon={<Folder size={14} />}
      title="Projects"
      flush
      actions={
        <>
          {button}
          <Menu label="More actions" icon={<MoreHorizontal size={16} />} items={[{ label: archived ? "Hide archived" : "Show archived", icon: <Archive size={14} />, onClick: () => setArchived(!archived) }]} />
        </>
      }
      tabs={<ProjectTabs value="all" />}
      toolbar={
        <ViewBar
          columns={columns}
          v={v}
          base={all ?? undefined}
          count={rows?.length}
          noun="projects"
        />
      }
    >
      {list.error || progress.error ? <div className="p-4"><ErrorNote message={list.error || progress.error} /></div> : null}
      {!all || !rows ? (
        list.error ? null : <Loading shape="table" />
      ) : !all.length ? (
        <Empty figure="format" title="No projects yet" action={button}>A project keeps the tasks, files and comments for one piece of work.</Empty>
      ) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="projects"
          onOpen={open}
          onNew={() => setAdding(true)}
          onRename={(p, name) => save(p, "name", name, "row")}
          card={{
            covers: ["name", "client", "progress"],
            draw: (p) => (
              <>
                <span className="flex items-start gap-2"><span className="flex h-5 items-center"><ProjectIcon project={p} /></span><span className="min-w-0 flex-1 text-[13px] leading-5 font-medium wrap-anywhere">{p.name}</span></span>
                {p.companies ? <span className="mt-1 block text-[13px] wrap-anywhere text-muted">{p.companies.name}</span> : null}
                <span className="mt-2 block text-[12px]"><ProgressBar p={progress.data?.get(p.id)} /></span>
              </>
            ),
          }}
          board={ws.role === "member" ? undefined : boardPlacer<Project>(sb, ws.id, "project", list)}
          onDelete={(ids) => (mine(ids) ? deleteLater(`Deleted ${countOf(ids.length, "projects")}`, ids, () => deleteRecords(sb, "project", ids), list.reload) : Promise.reject(new Error("Only the project lead and admins can delete a project")))}
        />
      )}
      {adding ? <NewProject onClose={() => setAdding(false)} onMade={(id) => open({ id })} /> : null}
    </Page>
  );
}
