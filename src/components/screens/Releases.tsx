"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { askConfirm } from "../Dialogs";
import { EditableField } from "../EditableField";
import { useTeamChoices } from "../FieldColumns";
import { AlignLeft, Ban, Calendar, CheckSquare, CircleDashed, Folder, Gauge, LinkIcon, MoreHorizontal, Plus, Rocket, ScrollText, Tag, Trash, Undo, User } from "../Icons";
import { applyView, countOf, listError, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Modal } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { allRows } from "../Records";
import { Select } from "../Select";
import { Avatar, Badge, Button, Empty, ErrorNote, Field, Input, Loading, must, Page, TextArea, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { notesFrom, releaseStateOf, RELEASE_STATES } from "@/lib/above";
import { share } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import type { Doc } from "@/lib/rich";
import { closedRow, dropRows, RELEASE, rowSaver, setRow, TASK_ROW, TaskRows, Text, useAboveProgress, useMine, type Release, type TaskRow } from "./aboveBits";
import { PLAN_PAGE } from "./Cycles";
import { useToday } from "./planBits";
import { ProgressBar } from "./projectBits";
import { ProjectTabs } from "./ProjectPlaces";
import { copyLink } from "./quoteBits";
import { blank, day, saveError } from "./shared";
import { Due, nameIn } from "./taskBits";
import { TaskSheet } from "./TaskSheet";

export function ReleasesScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const today = useToday();
  const hidden = useHidden();
  const mine = useMine();
  const team = useTeamChoices(sb, ws.id);
  const [adding, setAdding] = useState(false);
  const list = useLoad(() => allRows<Release>((a, b) => sb.from("releases").select(RELEASE).eq("workspace_id", ws.id).order("out_at", { ascending: false, nullsFirst: true }).order("due_on", { nullsFirst: false }).order("id").range(a, b)), `${ws.id}:releases`, `scr:${ws.id}:releases`);
  const progress = useAboveProgress();
  const save = rowSaver<Release>(sb, "releases", list);
  const v = useViews(sb, ws.id, "release", { presets: [{ id: "open", name: "Not released", config: { filters: [{ key: "state", op: "in", values: ["Not released"] }] } }] });
  const lead = (r: Release) => team.find((m) => m.value === r.lead_id)?.label ?? null;
  const columns: Column<Release>[] = [
    { key: "name", label: "Release", type: "text", first: true, icon: <Rocket size={13} />, get: (r) => r.name, render: (r) => <span className="font-medium wrap-anywhere">{r.name}</span> },
    { key: "state", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: RELEASE_STATES.map((s) => s.label), tones: Object.fromEntries(RELEASE_STATES.map((s) => [s.label, s.tone])), get: (r) => releaseStateOf(r.state).label, render: (r) => <Badge tone={releaseStateOf(r.state).tone}>{releaseStateOf(r.state).label}</Badge> },
    { key: "progress", label: "Progress", type: "number", width: 170, icon: <CheckSquare size={13} />, get: (r) => { const p = progress.of(r.id); return p ? share(p.done, p.total) : null; }, render: (r) => (progress.ready ? <ProgressBar p={progress.of(r.id)} /> : blank) },
    { key: "lead", label: "Lead", type: "select", icon: <User size={13} />, options: team.map((m) => m.label), edit: { type: "user", people: team, value: (r) => r.lead_id, save: (r, x) => save(r, { lead_id: x ? String(x) : null }) }, get: lead, render: (r) => (lead(r) ? <span className="flex items-center gap-1.5"><Avatar label={lead(r)!} size={16} /><span className="wrap-anywhere">{lead(r)}</span></span> : blank) },
    { key: "due", label: "Planned for", type: "date", icon: <Calendar size={13} />, edit: { type: "date", value: (r) => r.due_on, save: (r, x) => save(r, { due_on: x ? String(x) : null }) }, get: (r) => r.due_on, render: (r) => (r.due_on ? <Due due={r.due_on} closed={r.state !== "open"} today={today} /> : blank) },
    { key: "out", label: "Released", type: "date", icon: <Calendar size={13} />, get: (r) => r.out_at, render: (r) => day(r.out_at) ?? blank },
  ];
  const all = list.data?.filter((r) => !hidden.has(r.id)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const button = <Button onClick={() => setAdding(true)}><Plus size={14} /> New release</Button>;
  return (
    <Page icon={<Folder size={14} />} title="Projects" flush actions={button} tabs={<ProjectTabs value="releases" />} toolbar={<ViewBar columns={columns} v={v} gallery base={all ?? undefined} count={rows?.length} noun="releases" />}>
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : !all || !rows ? <Loading shape="table" /> : !all.length ? (
        <Empty figure="format" title="No releases yet" action={button}>A release groups tasks that go out together, also from different projects, with notes about what changed.</Empty>
      ) : (
        <ListTable
          columns={columns} base={all} rows={rows} v={v} noun="releases"
          onOpen={(r) => router.push(`/projects/releases/${r.id}`)}
          onNew={() => setAdding(true)}
          onRename={(r, name) => save(r, { name })}
          card={{ covers: ["name", "progress"], draw: (r) => <><span className="block text-[13px] leading-5 font-medium wrap-anywhere">{r.name}</span><span className="mt-2 block text-[12px]"><ProgressBar p={progress.of(r.id)} /></span></> }}
          onDelete={(ids) => { if (!all.filter((r) => ids.includes(r.id)).every(mine)) return listError("You can delete releases you made or lead"); deleteLater(`Deleted ${countOf(ids.length, "releases")}`, ids, () => dropRows(sb, "releases", ids), list.reload); }}
        />
      )}
      {adding ? <NewRelease onClose={() => setAdding(false)} onMade={(id) => router.push(`/projects/releases/${id}`)} /> : null}
    </Page>
  );
}

function NewRelease({ onClose, onMade }: { onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws, session } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const [v, setV] = useState({ name: "", about: "", lead_id: session.user.id as string | null, due_on: null as string | null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    if (busy) return;
    if (!v.name.trim()) return setError("Name required");
    setBusy(true);
    const { data, error: e } = await sb.from("releases").insert({ workspace_id: ws.id, ...v }).select("id").single();
    if (!e) return onMade((data as { id: string }).id);
    setBusy(false);
    setError(saveError(e.message));
  }
  return (
    <Modal title="New release" submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void add()}>Create</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name"><Input aria-label="Name" autoFocus maxLength={100} placeholder="Version 2.1 or March launch" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field icon={<User />} label="Lead"><Select ariaLabel="Lead" value={v.lead_id ?? ""} onChange={(id) => setV({ ...v, lead_id: id || null })} options={[{ value: "", label: "Nobody" }, ...team.map((m) => ({ value: m.value, label: m.label }))]} /></Field>
          <Field icon={<Calendar />} label="Planned for (optional)"><Input aria-label="Planned for" type="date" value={v.due_on ?? ""} onChange={(e) => setV({ ...v, due_on: e.target.value || null })} /></Field>
        </div>
        <Field icon={<AlignLeft />} label="Description (optional)"><TextArea aria-label="Description" rows={3} maxLength={4000} value={v.about} onChange={(e) => setV({ ...v, about: e.target.value })} /></Field>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** One release: its tasks, its notes, and letting it go. */
export function ReleaseScreen({ id }: { id: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const mine = useMine();
  const team = useTeamChoices(sb, ws.id);
  const [openId, setOpenId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [start, setStart] = useState<Doc | null>(null);
  const rec = useLoad(async () => must(await sb.from("releases").select(RELEASE).eq("id", id).maybeSingle()) as Release | null, `release:${id}`, `scr:release:${id}`);
  const tasks = useLoad(() => allRows<TaskRow>((a, b) => sb.from("tasks").select(TASK_ROW).eq("release_id", id).order("id").range(a, b)), `release-tasks:${id}`, `scr:release-tasks:${id}`);
  const progress = useAboveProgress();
  const r = rec.data;
  const back = { label: "Releases", onClick: () => router.push("/projects/releases") };
  if (rec.data === null && !rec.error) return <Page icon={<Rocket size={14} />} title="Release" back={back}><Empty figure="padlock" title="This release isn't available" action={<Button onClick={back.onClick}>Open releases</Button>} /></Page>;
  if (!r) return <Page icon={<Rocket size={14} />} title="Release" back={back}>{rec.error ? <ErrorNote message={rec.error} /> : <Loading shape="record" />}</Page>;
  const edits = mine(r), state = releaseStateOf(r.state), p = progress.of(id);
  const refresh = () => { tasks.reload(); progress.reload(); };
  const put = async (patch: Partial<Release>) => { try { await setRow(sb, "releases", id, patch); } catch (e) { notify(plainError(e, "Couldn't save")); return false; } rec.reload(); return true; };
  const place = async (task: string, to: string | null) => { const { error } = await withRetry(() => sb.from("tasks").update({ release_id: to }).eq("id", task)); if (error) notify(plainError(error.message, "Couldn't save")); refresh(); };
  // Notes are for others to read, so nothing of a private project gets in by itself.
  const finished = (tasks.data ?? []).filter((t) => t.project_states?.kind === "done" && !t.projects?.private);
  async function remove() {
    if (!(await askConfirm(`Delete “${r!.name}”?`, { body: "Its tasks stay, without a release. The notes are deleted.", ok: "Delete", danger: true }))) return;
    router.push("/projects/releases");
    deleteLater(`Deleted ${r!.name}`, [id], () => dropRows(sb, "releases", [id]));
  }
  return (
    <Page
      back={back} icon={<Rocket size={14} />} title={r.name} flush
      onRename={edits ? (name) => void put({ name }) : undefined}
      badge={<Badge tone={state.tone}>{state.label}</Badge>}
      actions={
        <>
          {edits && r.state === "open" ? <Button onClick={() => setLeaving(true)}><Rocket size={14} /> Release</Button> : null}
          <Menu label="More actions" icon={<MoreHorizontal size={16} />} items={[
            { label: "Copy link", icon: <LinkIcon size={14} />, onClick: () => void copyLink(`${window.location.origin}/projects/releases/${id}`) },
            ...(edits && r.state !== "open" ? [{ label: "Reopen", icon: <Undo size={14} />, onClick: () => void put({ state: "open" }) }] : []),
            ...(edits && r.state === "open" ? [{ label: "Drop release", icon: <Ban size={14} />, onClick: () => void put({ state: "dropped" }) }] : []),
            ...(edits ? [{ label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() }] : []),
          ]} />
        </>
      }
    >
      <div className="lg:grid lg:min-h-full lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className={PLAN_PAGE}>
          <Text icon={<ScrollText />} title="Release notes" doc={r.notes} start={start} people={team} team={team} edits={edits} empty="What's new, better or fixed?" onSave={(notes) => put({ notes })}
            more={!r.notes && finished.length ? <Button variant="ghost" onClick={() => setStart(notesFrom(finished.map((t) => ({ title: t.title, project: t.projects?.name ?? t.companies?.name ?? null }))))}><CheckSquare size={13} /> Start from finished tasks</Button> : null} />
          <TaskRows rows={tasks.data ?? null} error={tasks.error} team={team} empty="Add tasks here, or pick this release on a task." note={progress.left(id)} onOpen={setOpenId} onAdd={(t) => void place(t, id)} onRemove={(t) => void place(t.id, null)} />
        </div>
        <aside className="border-line-light max-lg:border-t lg:border-l lg:pt-2">
          <FieldGroup id="release:progress" title="Progress">
            <div className="flex items-start gap-2.5 px-2 py-1 text-[13px]"><Gauge size={14} className="mt-0.5 shrink-0 text-faint" />{p?.total ? <span><ProgressBar p={p} /><span className="mt-1 block text-[12px] text-muted">{share(p.done, p.total)}% done{p.late ? <span className="text-danger">, {p.late} overdue</span> : null}</span></span> : <span className="text-muted">No tasks yet</span>}</div>
          </FieldGroup>
          <FieldGroup id="release:details" title="Details">
            <EditableField wrap label="Lead" fieldKey="owner_id" type="user" readOnly={!edits} people={team} value={r.lead_id} onSave={(x) => put({ lead_id: x ? String(x) : null })} />
            <EditableField wrap label="Planned for" fieldKey="due_on" type="date" readOnly={!edits} value={r.due_on} onSave={(x) => put({ due_on: x ? String(x) : null })} />
            <EditableField wrap label="Description" fieldKey="description" type="long_text" readOnly={!edits} value={r.about || null} onSave={(x) => put({ about: x ? String(x) : "" })} />
            <p className="px-2 pt-1 text-[12px] text-muted">{r.out_at ? `Released on ${day(r.out_at)}. ` : ""}Added {r.created_by ? `by ${nameIn(team, r.created_by)} ` : ""}on {day(r.created_at)}</p>
          </FieldGroup>
        </aside>
      </div>
      {leaving ? <LetGo r={r} left={(tasks.data ?? []).filter((t) => !closedRow(t)).length} shut={progress.shut(id)} onClose={() => setLeaving(false)} onDone={() => { setLeaving(false); rec.reload(); refresh(); notify("Released"); }} /> : null}
      {openId ? <TaskSheet key={openId} id={openId} onOpen={setOpenId} onClose={() => setOpenId(null)} onChanged={refresh} /> : null}
    </Page>
  );
}

function LetGo({ r, left, shut, onClose, onDone }: { r: Release; left: number; /** Tasks in it this person can't open, finished or not. */ shut: number; onClose: () => void; onDone: () => void }) {
  const { sb, ws } = useApp();
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const others = useLoad(async () => must(await sb.from("releases").select("id, name").eq("workspace_id", ws.id).eq("state", "open").neq("id", r.id).order("due_on", { nullsFirst: false }).order("name").limit(1000)) as { id: string; name: string }[], `${ws.id}:open-releases:${r.id}`);
  async function go() {
    if (busy) return;
    setBusy(true);
    // Not tried again after a lost answer: the second time says it's already out.
    const { error: e } = await sb.rpc("release_out", { p_release: r.id, p_to: to || null });
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't release it"));
    onDone();
  }
  return (
    <Modal title={`Release ${r.name}`} submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void go()}><Rocket size={14} /> Release</Button></>}>
      <div className="space-y-4">
        <p className="text-[13px]">{left ? `${countOf(left, "tasks")} ${left === 1 ? "isn't" : "aren't"} finished yet.` : shut ? "Every task you can open is finished." : "Every task is finished."}{shut ? ` ${countOf(shut, "tasks")} of private projects ${shut === 1 ? "isn't" : "aren't"} counted here.` : ""}</p>
        {left || shut ? <Field icon={<CheckSquare />} label="Unfinished tasks"><Select ariaLabel="Unfinished tasks" value={to} onChange={setTo} options={[{ value: "", label: "Stay in this release" }, ...(others.data ?? []).map((x) => ({ value: x.id, label: `Move to ${x.name}` }))]} /></Field> : null}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
