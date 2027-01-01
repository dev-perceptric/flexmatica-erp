"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChoiceMenu, type Choice } from "../CellPicker";
import { EditableField } from "../EditableField";
import { usePublishTask, useRecent } from "../openTask";
import { Archive, Bell, BellOff, Building, Check, CheckSquare, Copy, FullPage, History, LinkIcon, ListTree, Lock, MessageCircle, MoreHorizontal, PanelRight, Repeat, Templates, Trash, Undo, WindowIcon, X } from "../Icons";
import { Modal, Sheet } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { deleteRecords } from "../Records";
import { Select } from "../Select";
import { rememberWorkspace } from "../Shell";
import { areaClass, Badge, Button, Empty, ErrorNote, Field, IconButton, Loading, must, quiet, Switch, TabNav, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { codeOf, PRIORITIES, priorityOf, type Mate, type Relation, type State } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { estimateText, repeatText, seedOf, SIZES, unitLabel, type Part, type Repeat as Repeating, type Unit } from "@/lib/planning";
import { plainDoc, withoutPictures, type Doc } from "@/lib/rich";
import type { FieldValue } from "@/lib/fieldTypes";
import { inboxChanged } from "./inboxBits";
import { hasClient, loadStates, type Project } from "./projectBits";
import { copyLink } from "./quoteBits";
import { LinkField } from "./RecordSheet";
import { openCycles, usePlan, useToday, type Plan } from "./planBits";
import { RepeatForm, TemplateForm } from "./Seeds";
import { TaskTime, useTimerKey } from "./timeBits";
import { day, useSaveField } from "./shared";
import { Faces, mateChoices, nameIn, TASK, TaskPicker, useProjectPeople, useTaskLabels, type Found, type Label, type Task } from "./taskBits";
import { Files, Links, onTask, Pulls, Relations, type PullRow, Subtasks, type Attached, type TaskLink } from "./TaskParts";
import { Changes, Comments, Reactions, type Comment, type Reaction } from "./TaskTalk";
import { Description, Versions } from "./TaskText";
import { FieldRows, typeOf, useShape } from "./fieldBits";
import { goalClosed, goalStateOf, releaseStateOf } from "@/lib/above";
import { useGoalNames, useReleaseNames, type GoalName } from "./aboveNames";
import { fieldsFor, wayOut, type FlowState, type TaskType } from "@/lib/rules";

type Home = { id: string; name: string; key: string; private: boolean; lead_id: string | null; default_assignee: string | null; parts: Part[]; estimate_in: Unit; billable: boolean } & Pick<Project, "project_shares" | "project_guests">;
export type Open = Task & { workspace_id: string; description: string; doc: Doc | null; doc_rev: number; owner_id: string | null; company_id: string | null; projects: Home | null; companies: { id: string; name: string } | null };
export type Around = { above: (Found | null)[]; relations: { id: string; kind: Relation; task: Found | null }[]; hidden_subs: number };

type Look = "side" | "window" | "page";
const LOOKS: { value: Look; label: string; icon: React.ReactNode }[] = [
  { value: "side", label: "Beside the list", icon: <PanelRight size={14} /> },
  { value: "window", label: "In a window", icon: <WindowIcon size={14} /> },
  { value: "page", label: "Full page", icon: <FullPage size={14} /> },
];
const LOOK_KEY = "flex:task-look";
const readLook = (): Look => {
  try { const v = window.localStorage.getItem(LOOK_KEY); return LOOKS.find((l) => l.value === v)?.value ?? "side"; } catch { return "side"; }
};

/** One task, open beside the list it was picked from, in a window or on the whole page. */
export function TaskSheet({ id, onOpen, onClose, onChanged }: { id: string; /** Opens another task in the same place, like a subtask. */ onOpen: (id: string) => void; onClose: () => void; onChanged: () => void }) {
  const { sb, ws, session } = useApp();
  const today = useToday();
  const me = session.user.id;
  const hidden = useHidden();
  const [tab, setTab] = useState<"comments" | "history">("comments");
  const [look, setLook] = useState<Look>(() => (typeof window === "undefined" ? "side" : readLook()));
  const [more, setMore] = useState<"versions" | "copy" | "repeat" | "template" | null>(null);
  const rec = useLoad(async () => {
    const res = await sb.from("tasks").select(`${TASK}, workspace_id, description, doc, doc_rev, owner_id, company_id, projects(id, name, key, private, lead_id, default_assignee, parts, estimate_in, billable, project_shares(is_on), project_guests(id)), companies(id, name)`).eq("id", id).maybeSingle();
    if (res.error) throw new Error(res.error.message);
    const task = res.data as unknown as Open | null;
    if (!task) throw new Error("Task not found. It may have been deleted, or its project may be private.");
    // A link from an email can lead to another of someone's agencies.
    if (task.workspace_id !== ws.id) {
      const { data } = await sb.from("workspaces").select("name").eq("id", task.workspace_id).maybeSingle();
      return { elsewhere: { id: task.workspace_id, name: (data?.name as string | undefined) ?? "another workspace" }, task: null };
    }
    const [states, subs, around, files, links, comments, reactions, follow, pulls] = await Promise.all([
      task.project_id ? loadStates(sb, task.project_id) : [],
      sb.from("tasks").select(`${TASK}, projects(id, name, key)`).eq("parent_id", id).order("created_at"),
      sb.rpc("task_around", { p_task: id }),
      sb.from("task_files").select("id, name, size, author_id, created_at").eq("task_id", id).eq("inline", false).order("created_at"),
      sb.from("task_links").select("id, url, title, author_id, created_at").eq("task_id", id).order("created_at"),
      sb.from("task_comments").select("id, body, doc, parent_id, author_id, mentions, created_at, edited_at, shared, by_name, by_email, by_rule, hidden_at").eq("task_id", id).order("created_at"),
      sb.from("task_reactions").select("id, comment_id, user_id, emoji").eq("task_id", id).order("created_at"),
      sb.from("task_followers").select("following").eq("task_id", id).eq("user_id", me).maybeSingle(),
      sb.from("pull_tasks").select("pulls(id, repo, number, title, url, state, author, updated_at)").eq("task_id", id),
    ]);
    return {
      elsewhere: null, task, states, subs: must(subs) as unknown as (Task & { projects: { id: string; name: string; key: string } | null })[], around: (must(around) as Around | null) ?? { above: [], relations: [], hidden_subs: 0 },
      files: must(files) as Attached[], links: must(links) as TaskLink[], comments: must(comments) as Comment[], reactions: must(reactions) as Reaction[], following: (follow.data as { following: boolean } | null)?.following ?? false,
      pulls: (must(pulls) as unknown as { pulls: PullRow }[]).map((x) => x.pulls).sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    };
  }, `task:${id}`);
  const t = rec.data?.task;
  const found = !!t;
  // Opening a task reads its news.
  useEffect(() => {
    if (!found) return;
    void sb.from("notices").update({ read_at: new Date().toISOString() }).eq("task_id", id).eq("user_id", me).is("read_at", null).select("id").then(({ data }) => { if (data?.length) inboxChanged(); });
  }, [sb, id, me, found]);
  const { team, people } = useProjectPeople(t?.projects);
  const labels = useTaskLabels(t ? t.project_id : undefined);
  const { plan } = usePlan(t?.projects);
  const { shape } = useShape(t?.projects);
  const manages = ws.role !== "member" || t?.projects?.lead_id === me;
  const saved = () => { rec.reload(); onChanged(); };
  const save = useSaveField("task", id, saved);
  const states = rec.data?.states ?? [];
  const closed = !!t?.done_at;
  const flows = !!t?.projects?.parts.includes("flow");
  const waits = flows ? states.find((s) => s.id === t!.state_id && s.yes_to) : undefined;
  // Only where a move to the finished column is allowed.
  const done = states.filter((s) => s.kind === "done").sort((a, b) => a.position - b.position)[0];
  const ends = !flows || closed || wayOut(states, t!.state_id, true, me, manages).some((s) => s.id === done?.id);
  const locked = !!t?.archived_at;
  const code = t ? codeOf(t) : null;
  const say = (error: { message: string } | null, done?: string) => { if (error) notify(plainError(error.message, "Couldn't save")); else if (done) notify(done); saved(); };
  function remove() {
    onClose();
    deleteLater("Deleted task", [id], () => deleteRecords(sb, "task", [id]), onChanged);
  }
  async function archive(on: boolean) {
    const { error } = await withRetry(() => sb.rpc("task_archive", { p_ids: [id], p_on: on }));
    say(error, on ? "Task archived" : "Task restored");
  }
  async function follow() {
    const on = !rec.data!.following;
    const { error } = await withRetry(() => sb.from("task_followers").upsert({ task_id: id, workspace_id: ws.id, user_id: me, following: on }, { onConflict: "task_id,user_id" }));
    if (error) notify(plainError(error.message, "Couldn't save"));
    else notify(on ? "Changes to this task will reach your Inbox" : "You'll only hear when you're mentioned or assigned");
    rec.reload();
  }
  const pickLook = (v: Look) => { setLook(v); try { window.localStorage.setItem(LOOK_KEY, v); } catch {} };
  useRecent("task", t?.id);
  /** Opens a field of this task, as a click on it would. */
  const field = (key: string) => () => {
    // Once whatever asked for it (the search window) is gone, and the comments are back in place of the history.
    let tries = 0;
    const open = () => {
      const el = document.querySelector<HTMLElement>(`[data-task="${id}"] [data-key="${key}"]`);
      const to = el?.querySelector<HTMLElement>(key === "comment" ? "[contenteditable=true]" : "button:not([disabled])");
      if (!to) { if (tries++ < 20) setTimeout(open, 50); return; }
      to.scrollIntoView({ block: "nearest" });
      if (key === "comment") to.focus();
      else to.click();
    };
    setTimeout(open, 0);
  };
  const clocking = useTimerKey(id);
  const timed = !!t?.projects?.parts.includes("time");
  const mine = !!t?.assignees.includes(me);
  usePublishTask(t && !locked ? {
    id, title: [code, t.title].filter(Boolean).join(" "),
    deeds: [
      ...(states.length ? [{ key: "s", label: "Change status", run: field("status") }] : []),
      { key: "p", label: "Change priority", run: field("priority") },
      { key: "a", label: "Pick people", run: field("people") },
      { key: "i", label: mine ? "Take me off this task" : "Assign to me", run: () => void save("assignees", mine ? t.assignees.filter((a) => a !== me) : [...t.assignees, me], t.assignees) },
      { key: "d", label: "Set due date", run: field("due") },
      { key: "b", label: "Set start date", run: field("start") },
      { key: "l", label: "Add labels", run: field("labels") },
      { key: "m", label: "Move to a project", run: field("project") },
      ...(timed || clocking.own ? [{ key: "t", label: clocking.label, run: clocking.press }] : []),
      { key: "c", label: "Write a comment", run: () => { setTab("comments"); field("comment")(); } },
      { key: "f", label: rec.data?.following ? "Stop following" : "Follow", run: () => void follow() },
      { key: "y", label: "Copy link", run: () => void copyLink(`${window.location.origin}/tasks/${id}`) },
    ],
  } : null);
  // As it is now. A text from before there was formatting comes along too.
  const seed = () => seedOf({ ...t!, doc: withoutPictures(t!.doc ?? (t!.description ? plainDoc(t!.description) : null)), subs: rec.data?.subs }, today);
  const nowLook = LOOKS.find((l) => l.value === look)!;
  const wide = look !== "side";
  return (
    <Sheet open over peek wide look={look === "side" ? undefined : look} onClose={onClose} label={t?.title ?? "Task"}>
      <div data-task={id} className="flex h-full min-h-0 flex-col">
        <div className="flex min-h-12 shrink-0 items-center gap-1 border-b border-line px-3 py-1.5">
          <CheckSquare size={14} className="mx-1 shrink-0 text-muted" />
          <span className="min-w-0 flex-1 text-[13px] text-muted wrap-anywhere">
            {t?.projects ? <Link href={`/projects/${t.projects.id}`} className="hover:text-ink hover:underline">{t.projects.name}</Link> : "Tasks"}
            {code ? <span className="ml-2 text-faint tabular-nums">{code}</span> : null}
          </span>
          {t && !locked && !waits && ends ? <Button variant="ghost" onClick={() => void save("done_at", closed ? null : new Date().toISOString())}>{closed ? <><Undo size={14} /> Reopen</> : <><Check size={14} /> Mark done</>}</Button> : null}
          {t ? <IconButton label={rec.data!.following ? "Stop following" : "Follow"} aria-pressed={!!rec.data!.following} onClick={() => void follow()}>{rec.data!.following ? <Bell size={15} className="text-signal" /> : <BellOff size={15} />}</IconButton> : null}
          <span className="hidden md:block"><Menu label={`Shown: ${nowLook.label.toLowerCase()}`} icon={nowLook.icon} items={LOOKS.map((l) => ({ label: l.label, icon: l.icon, onClick: () => pickLook(l.value) }))} /></span>
          {t ? (
            <Menu
              label="More actions"
              icon={<MoreHorizontal size={16} />}
              items={[
                { label: "Copy link", icon: <LinkIcon size={14} />, onClick: () => void copyLink(`${window.location.origin}/tasks/${id}`) },
                ...(t.project_id ? [{ label: "Make a copy", icon: <Copy size={14} />, onClick: () => setMore("copy") }, ...(t.private ? [] : [{ label: "Repeat", icon: <Repeat size={14} />, onClick: () => setMore("repeat") }, { label: "Save as template", icon: <Templates size={14} />, onClick: () => setMore("template") }])] : []),
                { label: "Version history", icon: <History size={14} />, onClick: () => setMore("versions") },
                ...(closed || locked ? [{ label: locked ? "Restore" : "Archive", icon: <Archive size={14} />, onClick: () => void archive(!locked) }] : []),
                { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: remove },
              ]}
            />
          ) : null}
          <IconButton label="Close" align="end" onClick={onClose}><X size={15} /></IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {rec.error ? <div className="p-4"><ErrorNote message={rec.error} /></div> : null}
          {rec.data?.elsewhere ? (
            <Empty figure="query" title={`This task is in ${rec.data.elsewhere.name}`} action={<Button onClick={() => { rememberWorkspace(rec.data!.elsewhere!.id); window.history.replaceState(null, "", `/tasks/${id}`); window.location.reload(); }}>Switch to it</Button>} />
          ) : !t || !rec.data?.task ? (
            rec.error ? null : <div className="p-4"><Loading shape="record" /></div>
          ) : (
            <div className={wide ? "md:mx-auto md:grid md:max-w-6xl md:grid-cols-[minmax(0,1fr)_340px]" : ""}>
              <div className={wide ? "md:col-start-1 md:row-start-1" : ""}>
                {locked ? (
                  <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas px-3 py-2 text-[13px]">
                    <span>This task is archived, so it can only be read.</span>
                    <Button variant="ghost" onClick={() => void archive(false)}>Restore</Button>
                  </div>
                ) : null}
                {waits && !locked ? <Approval key={waits.id} t={t} state={waits} states={states} team={team} manages={manages} onDone={saved} /> : null}
                <div className="px-4 pt-4 pb-2">
                  {rec.data.around.above.length ? (
                    <nav aria-label="Parent tasks" className="mb-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 px-2 text-[12px] text-muted">
                      <ListTree size={12} className="shrink-0" />
                      {rec.data.around.above.map((a, i) => (
                        <span key={a?.id ?? i} className="flex min-w-0 items-center gap-1.5">
                          {i ? <span aria-hidden className="text-faint">/</span> : null}
                          {a ? <button type="button" onClick={() => onOpen(a.id)} className="text-left wrap-anywhere hover:text-ink hover:underline">{a.title}</button> : <Hidden />}
                        </span>
                      ))}
                    </nav>
                  ) : null}
                  <Words key={`t${id}`} label="Title" value={t.title} required max={300} oneLine readOnly={locked} className="text-[18px] leading-snug font-medium" onSave={(v) => save("title", v)} />
                  <div className="mt-1"><Description key={`d${id}${locked}`} t={t} people={people} onSaved={saved} /></div>
                  <div className="px-2"><Reactions t={t} comment={null} all={rec.data.reactions} team={team} onChanged={rec.reload} /></div>
                </div>
              </div>
              <div className={wide ? "border-line-light md:col-start-2 md:row-span-2 md:row-start-1 md:border-l md:pt-2" : ""}>
                <Fields t={t} parent={rec.data.around.above.at(-1)} states={wayOut(states, t.state_id, flows, me, manages)} types={shape.types} team={team} people={people} labels={labels.rows} plan={plan} save={save} onMoved={() => { saved(); labels.reload(); }} />
                {fieldsFor(shape.fields, typeOf(shape.types, t.type_id)?.id ?? null).length ? <FieldGroup id="task:fields" title="Fields"><FieldRows t={t} shape={shape} states={states} team={team} people={people} today={today} locked={locked} save={save} /></FieldGroup> : null}
                {timed ? <TaskTime task={id} estimate={t.projects!.estimate_in === "hours" && t.estimate ? Math.round(t.estimate * 60) : null} billable={t.projects!.billable} locked={locked} team={team} /> : null}
              </div>
              <div className={wide ? "md:col-start-1 md:row-start-2" : ""}>
                <Subtasks t={t} subs={rec.data.subs.filter((s) => !hidden.has(s.id))} hidden={rec.data.around.hidden_subs} team={team} onOpen={onOpen} onChanged={saved} />
                {t.project_id ? <Relations t={t} list={rec.data.around.relations} onOpen={onOpen} onChanged={saved} /> : null}
                <Pulls list={rec.data.pulls} />
                <Links at={onTask(t)} links={rec.data.links.filter((l) => !hidden.has(l.id))} onChanged={rec.reload} />
                <Files at={onTask(t)} files={rec.data.files.filter((f) => !hidden.has(f.id))} team={team} onChanged={rec.reload} />
                <div className="border-t border-line px-4 pt-2 pb-6">
                  {t.project_id ? <TabNav look="line" label="Activity" value={tab} onChange={setTab} tabs={[{ value: "comments", label: "Comments", icon: <MessageCircle />, count: rec.data.comments.length || undefined }, { value: "history", label: "History", icon: <History /> }]} /> : <h3 className="py-2 text-[13px] font-medium">Comments</h3>}
                  {tab === "history" && t.project_id ? <Changes id={id} stamp={JSON.stringify([t, rec.data.links.length, rec.data.files.length, rec.data.around.relations])} team={team} unit={t.projects?.estimate_in} /> : <div data-key="comment"><Comments t={t} comments={rec.data.comments.filter((c) => !hidden.has(c.id))} reactions={rec.data.reactions} team={team} people={people} onChanged={rec.reload} /></div>}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      {clocking.window}
      {t && more === "versions" ? <Versions t={t} team={team} onClose={() => setMore(null)} onRestored={saved} /> : null}
      {t && more === "copy" ? <CopyTask t={t} onClose={() => setMore(null)} onMade={(made) => { setMore(null); onChanged(); onOpen(made); }} /> : null}
      {t?.projects && more === "repeat" ? <RepeatForm project={t.projects} was={null} seed={seed()} team={team} people={people} labels={labels.rows} plan={plan} unit={t.projects.estimate_in} onClose={() => setMore(null)} onDone={() => setMore(null)} /> : null}
      {t?.projects && more === "template" ? <TemplateForm project={t.projects} was={null} seed={seed()} team={team} people={people} labels={labels.rows} plan={plan} unit={t.projects.estimate_in} onClose={() => setMore(null)} onDone={() => setMore(null)} /> : null}
    </Sheet>
  );
}

/** What a task in an approval column waits for, and the two answers for whoever can give them. */
function Approval({ t, state, states, team, manages, onDone }: { t: Open; state: FlowState; states: FlowState[]; team: Mate[]; manages: boolean; onDone: () => void }) {
  const { sb, session } = useApp();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const may = manages || state.approvers.includes(session.user.id);
  const to = (id: string | null) => states.find((s) => s.id === id)?.name ?? "another column";
  async function answer(yes: boolean) {
    if (busy) return;
    setBusy(true);
    const { error } = await sb.rpc("task_decide", { p_task: t.id, p_yes: yes, p_note: yes ? "" : note, p_state: state.id });
    setBusy(false);
    if (error) notify(plainError(error.message, "Couldn't save your answer"));
    else { setAsking(false); notify(`${yes ? "Approved" : "Declined"}. Moved to ${to(yes ? state.yes_to : state.no_to)}`); }
    onDone();
  }
  return (
    <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas px-3 py-2 text-[13px]">
      <span className="min-w-0 wrap-anywhere"><span className="block font-medium">Waiting for approval</span><span className="block text-[12px] text-muted">{may ? `Yes moves it to ${to(state.yes_to)}, no to ${to(state.no_to)}` : `${state.approvers.length ? state.approvers.map((a) => nameIn(team, a)).join(" or ") : "The project lead or an admin"} can answer`}</span></span>
      {may ? <span className="flex gap-2"><Button variant="ghost" disabled={busy} onClick={() => setAsking(true)}><X size={14} /> Decline</Button><Button busy={busy && !asking} onClick={() => void answer(true)}><Check size={14} /> Approve</Button></span> : null}
      {asking ? (
        <Modal title="Decline this task" submit onClose={() => setAsking(false)} footer={<><Button variant="ghost" onClick={() => setAsking(false)}>Cancel</Button><Button busy={busy} onClick={() => void answer(false)}>Decline</Button></>}>
          <Field label="What should change (optional)"><textarea autoFocus aria-label="What should change" rows={4} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} className={areaClass} /></Field>
          <p className="text-[12px] text-muted">It&apos;s added as a comment for the team.</p>
        </Modal>
      ) : null}
    </div>
  );
}

/** A task that exists, in a project that isn't open to whoever looks. */
export const Hidden = () => <span className="inline-flex items-center gap-1 text-faint"><Lock size={11} /> A private task</span>;

type Save = (key: string, value: FieldValue, was?: FieldValue) => Promise<boolean>;
const projectNames = (sb: ReturnType<typeof useApp>["sb"], ws: string) => async () => must(await sb.from("projects").select("id, name, key").eq("workspace_id", ws).is("archived_at", null).order("name")) as Pick<Project, "id" | "name" | "key">[];

function CopyTask({ t, onClose, onMade }: { t: Open; onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws } = useApp();
  const projects = useLoad(projectNames(sb, ws.id), `${ws.id}:project-names`, `scr:${ws.id}:project-names`);
  const [to, setTo] = useState(t.project_id!);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function make() {
    if (busy) return;
    setBusy(true);
    // Not tried again after a lost answer: that could make two.
    const { data, error: e } = await sb.rpc("task_copy", { p_task: t.id, p_project: to });
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't copy the task"));
    notify("Task copied");
    onMade(data as string);
  }
  const places = [...(projects.data?.some((p) => p.id === t.project_id) ? [] : [t.projects!]), ...(projects.data ?? [])];
  return (
    <Modal title="Make a copy" submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void make()}>Copy</Button></>}>
      <Field label="Project"><Select key={places.length} ariaLabel="Project" value={to} onChange={setTo} options={places.map((p) => ({ value: p.id, label: p.name, hint: p.key }))} /></Field>
      <p className="text-[12px] text-muted">The copy keeps the description, links and dates. Comments, subtasks and attached files stay with the original{to === t.project_id ? "" : ", and so do labels and people the other project doesn't have"}.</p>
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}

/** Text edited where it stands. It saves when it's left, also by closing the panel. */
function Words({ label, value, placeholder, required = false, oneLine = false, readOnly = false, max, className, onSave }: { label: string; value: string; placeholder?: string; required?: boolean; oneLine?: boolean; readOnly?: boolean; max: number; className: string; onSave: (v: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const text = draft ?? value;
  const latest = useRef({ draft, value, onSave });
  useEffect(() => {
    latest.current = { draft, value, onSave };
    const el = box.current;
    if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; }
  });
  const put = async () => {
    const { draft: d, value: was, onSave: go } = latest.current;
    if (d === null) return;
    const next = d.trim();
    if (next === was || (required && !next)) return setDraft(null);
    // What was typed stays until it's saved.
    if (await go(next)) setDraft((now) => (now === d ? null : now));
  };
  useEffect(() => () => {
    const { draft: d, value: was, onSave: go } = latest.current;
    if (d !== null && d.trim() !== was && (d.trim() || !required)) void go(d.trim());
  }, [required]);
  return (
    <textarea
      ref={box}
      rows={1}
      value={text}
      maxLength={max}
      readOnly={readOnly}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => setDraft(oneLine ? e.target.value.replace(/\n+/g, " ") : e.target.value)}
      onBlur={() => void put()}
      onKeyDown={(e) => { if (e.key === "Enter" && (oneLine || e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.blur(); } }}
      className={`${quiet} block resize-none overflow-hidden ${className}`}
    />
  );
}

/** Everyone in the project, or only some people. Whoever made it, has it, or runs the project or the agency always sees it. */
function SeenBy({ t, team, people, locked, save }: { t: Open; team: Mate[]; people: Mate[]; locked: boolean; save: Save }) {
  const { sb, ws } = useApp();
  const list = useLoad(async () => (t.private ? (must(await sb.from("task_people").select("user_id").eq("task_id", t.id).order("created_at")) as { user_id: string }[]).map((p) => p.user_id) : []), `task-people:${t.id}:${t.private}`);
  const picked = list.data ?? [];
  async function put(next: string[]) {
    const more = next.filter((p) => !picked.includes(p)), less = picked.filter((p) => !next.includes(p));
    const done = [more.length ? await sb.from("task_people").insert(more.map((user_id) => ({ workspace_id: ws.id, task_id: t.id, user_id }))) : null, less.length ? await sb.from("task_people").delete().eq("task_id", t.id).in("user_id", less) : null];
    const error = done.find((d) => d?.error)?.error;
    if (error) notify(plainError(error.message, "Couldn't save"));
    list.reload();
    return !error;
  }
  return (
    <>
      <LinkField name="private" label="Visible to">
        {locked ? <span className="flex min-h-8 items-center px-1 text-[13px]">{t.private ? "Some people" : "The whole project"}</span> : <Select className={BARE} ariaLabel="Visible to" value={t.private ? "some" : "all"} onChange={(v) => void save("private", v === "some")} options={[{ value: "all", label: "The whole project" }, { value: "some", label: "Some people" }]} />}
      </LinkField>
      {t.private ? (
        <>
          <Several name="also" label="Also visible to" empty="Nobody else" placeholder="Find a teammate" locked={locked} picked={picked} choices={mateChoices([...people, ...picked.filter((a) => !people.some((p) => p.value === a)).map((a) => ({ value: a, label: nameIn(team, a) }))])} show={<Faces who={picked} team={team} names />} onSave={put} />
          <p className="px-3 pb-1 text-[12px] text-muted">Its assignees, its creator, the project lead and admins always see it, and so does everyone who sees a hidden task it is in.</p>
        </>
      ) : null}
    </>
  );
}

function Fields({ t, parent, states, types, team, people, labels, plan, save, onMoved }: { t: Open; /** Undefined at the top, null when it's private. */ parent: Found | null | undefined; states: State[]; types: TaskType[]; team: Mate[]; people: Mate[]; labels: Label[]; plan: Plan; save: Save; onMoved: () => void }) {
  const { sb, ws } = useApp();
  const locked = !!t.archived_at;
  const projects = useLoad(projectNames(sb, ws.id), `${ws.id}:project-names`, `scr:${ws.id}:project-names`);
  const places = [...(t.projects && !projects.data?.some((p) => p.id === t.projects!.id) ? [t.projects] : []), ...(projects.data ?? [])];
  const up = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const tone = (name: string) => labels.find((l) => l.name === name)?.color ?? "gray";
  const today = useToday();
  const unit = t.projects?.estimate_in ?? "hours";
  const cycle = plan.cycles.find((c) => c.id === t.cycle_id);
  const milestone = plan.milestones.find((m) => m.id === t.milestone_id);
  const releases = useReleaseNames().data ?? [], release = releases.find((r) => r.id === t.release_id);
  async function move(to: string) {
    if (to === (t.project_id ?? "")) return;
    const { error } = await sb.rpc("update_record", { p_type: "task", p_id: t.id, p_key: "project_id", p_value: to || null });
    if (error) return notify(plainError(error.message, "Couldn't move the task"));
    notify(to ? `Moved to ${places.find((p) => p.id === to)?.name ?? "the project"}` : "Taken out of the project");
    onMoved();
  }
  return (
    <FieldGroup id="task:general" title="Details">
      {states.length ? <div data-key="status" className="contents"><EditableField wrap required readOnly={locked} label="Status" fieldKey="status" type="select" options={states.map((s) => s.name)} value={states.find((s) => s.id === t.state_id)?.name ?? null} onSave={(v) => { const to = states.find((s) => s.name === v); return to ? save("state_id", to.id) : Promise.resolve(false); }} /> </div> : null}
      {types.length ? <EditableField wrap required readOnly={locked} label="Type" fieldKey="type" type="select" options={types.filter((x) => !x.is_off || x.id === t.type_id).map((x) => x.name)} config={{ colors: Object.fromEntries(types.map((x) => [x.name, x.color])) }} value={typeOf(types, t.type_id)?.name ?? null} onSave={(v) => { const to = types.find((x) => x.name === v); return to ? save("type_id", to.id) : Promise.resolve(false); }} /> : null}
      <div data-key="people" className="contents"><Several name="people" label="Assignees" empty="Nobody" placeholder="Find a teammate" locked={locked} picked={t.assignees} choices={mateChoices([...people, ...t.assignees.filter((a) => !people.some((p) => p.value === a)).map((a) => ({ value: a, label: nameIn(team, a) }))])} show={<Faces who={t.assignees} team={team} names />} onSave={(v, was) => save("assignees", v, was)} /></div>
      <div data-key="priority" className="contents"><EditableField wrap readOnly={locked} label="Priority" fieldKey="priority" type="select" options={PRIORITIES.map((p) => p.label)} value={priorityOf(t.priority).label} onSave={(v) => save("priority", PRIORITIES.find((p) => p.label === v)?.value ?? "none")} /></div>
      <div data-key="due" className="contents"><EditableField wrap readOnly={locked} label="Due date" fieldKey="due_on" type="date" value={t.due_at} onSave={(v) => save("due_at", v)} /></div>
      <div data-key="start" className="contents"><EditableField wrap readOnly={locked} label="Start date" fieldKey="start_on" type="date" value={t.start_on} onSave={(v) => save("start_on", v)} /></div>
      {unit === "sizes" ? <EditableField wrap readOnly={locked} label="Size" fieldKey="estimate" type="select" options={SIZES.map((s) => s.label)} value={t.estimate == null ? null : estimateText(t.estimate, unit)} onSave={(v) => save("estimate", SIZES.find((s) => s.label === v)?.value ?? null)} /> : <EditableField wrap readOnly={locked} label={unitLabel(unit)} fieldKey="estimate" type="number" value={t.estimate} onSave={(v) => save("estimate", v)} />}
      {plan.parts.includes("cycles") ? (
        <LinkField name="cycle" label="Cycle">
          {locked || (cycle?.ended_at && t.done_at) ? <span className="flex min-h-8 items-center px-1 text-[13px]">{cycle?.name ?? "None"}</span> : <Select key={t.cycle_id ?? "none"} className={BARE} ariaLabel="Cycle" value={t.cycle_id ?? ""} onChange={(v) => void save("cycle_id", v || null)} options={[{ value: "", label: "None" }, ...(cycle?.ended_at ? [{ value: cycle.id, label: cycle.name, hint: "Ended" }] : []), ...openCycles(plan, today)]} />}
        </LinkField>
      ) : null}
      {plan.parts.includes("modules") ? <ModulesField plan={plan} locked={locked} picked={t.modules} onSave={(v, was) => save("modules", v, was)} /> : null}
      {plan.parts.includes("milestones") ? (
        <LinkField name="milestone" label="Milestone">
          {locked ? <span className="flex min-h-8 items-center px-1 text-[13px]">{milestone?.name ?? "None"}</span> : <Select key={t.milestone_id ?? "none"} className={BARE} ariaLabel="Milestone" value={t.milestone_id ?? ""} onChange={(v) => void save("milestone_id", v || null)} options={[{ value: "", label: "None" }, ...plan.milestones.map((m) => ({ value: m.id, label: m.name, hint: m.due_on ? day(m.due_on)! : undefined }))]} />}
          {milestone?.due_on && t.due_at && !t.done_at && t.due_at > milestone.due_on ? <p className="px-1 pb-1 text-[12px] text-warning">This task is due after the milestone, on {day(milestone.due_on)}</p> : null}
        </LinkField>
      ) : null}
      {releases.length ? (
        <LinkField name="release" label="Release">
          {locked ? <span className="flex min-h-8 items-center px-1 text-[13px]">{release?.name ?? "None"}</span> : <Select key={t.release_id ?? "none"} className={BARE} ariaLabel="Release" value={t.release_id ?? ""} onChange={(v) => void save("release_id", v || null)} options={[{ value: "", label: "None" }, ...releases.filter((r) => r.state === "open" || r.id === t.release_id).map((r) => ({ value: r.id, label: r.name, hint: r.state === "open" ? undefined : releaseStateOf(r.state).label }))]} />}
        </LinkField>
      ) : null}
      <TaskGoals task={t.id} locked={locked} onChanged={onMoved} />
      {t.repeat_id ? <Repeats id={t.repeat_id} /> : null}
      <div data-key="labels" className="contents"><Several name="labels" label="Labels" empty="None" placeholder="Find or add a label" add locked={locked} picked={t.labels} choices={labels.map((l) => ({ value: l.name, label: l.grp ? `${l.grp} ${l.name}` : l.name, look: <span className="flex items-center gap-2"><Badge tone={l.color}>{l.name}</Badge>{l.grp ? <span className="text-[12px] text-faint">{l.grp}</span> : null}</span> }))} show={<span className="flex flex-wrap gap-1">{t.labels.map((l) => <Badge key={l} tone={tone(l)}>{l}</Badge>)}</span>} onSave={async (v, was) => { const ok = await save("labels", v, was); if (ok && v.some((x) => !labels.some((l) => l.name === x))) onMoved(); return ok; }} /></div>
      {t.project_id ? (
        <LinkField name="parent" label="Parent task">
          <button ref={up} type="button" disabled={locked} aria-haspopup="dialog" aria-expanded={picking} aria-label="Parent task" onClick={() => setPicking(true)} className="min-h-8 w-full rounded-md py-1 text-left text-[13px] outline-none enabled:hover:bg-hover disabled:cursor-default focus-visible:shadow-focus">
            {parent ? <span className="wrap-anywhere">{parent.title}</span> : t.parent_id && parent === null ? <Hidden /> : t.parent_id && !parent ? <span className="text-muted">A task in the trash</span> : <span className="text-faint">None</span>}
          </button>
          {picking ? <TaskPicker anchor={up} label="Find a parent task" not={t.id} onPick={(p) => void save("parent_id", p.id)} onClear={t.parent_id ? () => void save("parent_id", null) : undefined} onClose={() => setPicking(false)} /> : null}
        </LinkField>
      ) : null}
      <div data-key="project" className="contents"><LinkField name="project" label="Project">
        {locked ? <span className="flex min-h-8 items-center px-1 text-[13px]">{t.projects?.name ?? "No project"}</span> : <Select key={t.project_id ?? "none"} className="!bg-transparent !shadow-none" ariaLabel="Project" value={t.project_id ?? ""} onChange={(v) => void move(v)} options={[{ value: "", label: "No project" }, ...places.map((p) => ({ value: p.id, label: p.name, hint: p.key }))]} />}
      </LinkField></div>
      {t.projects ? <SeenBy t={t} team={team} people={people} locked={locked} save={save} /> : null}
      {t.projects && !t.private && (t.shared || hasClient(t.projects)) ? (
        <LinkField name="shared" label="Client">
          <span className="flex min-h-8 items-center gap-2 px-1 text-[13px]"><Switch label="Visible to client" on={t.shared} disabled={locked} onChange={(on) => void save("shared", on)} /> Visible to client</span>
        </LinkField>
      ) : null}
      {t.companies ? (
        <LinkField name="company_id" label="Client">
          <Link href={`/clients/${t.companies.id}/tasks`} className="flex min-h-8 items-center gap-1.5 px-1 text-[13px] hover:underline"><Building size={13} className="shrink-0 text-faint" /><span className="wrap-anywhere">{t.companies.name}</span></Link>
        </LinkField>
      ) : null}
    </FieldGroup>
  );
}

/** The modules a task is in. One that's gone since isn't shown. */
export function ModulesField({ plan, picked, locked, onSave }: { plan: Plan; picked: string[]; locked?: boolean; onSave: (v: string[], was: string[]) => Promise<boolean> }) {
  const inside = plan.modules.filter((m) => picked.includes(m.id));
  return <Several name="modules" label="Modules" empty="None" placeholder="Find a module" locked={locked} picked={inside.map((m) => m.id)} choices={plan.modules.map((m) => ({ value: m.id, label: m.name, look: <span className="wrap-anywhere">{m.name}</span> }))} show={<span className="flex flex-wrap gap-1">{inside.map((m) => <Badge key={m.id}>{m.name}</Badge>)}</span>} onSave={onSave} />;
}

/** The goals a task works toward by itself. Those of its project count without this. */
function TaskGoals({ task, locked, onChanged }: { task: string; locked: boolean; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const names = useGoalNames().data ?? [];
  const on = names.length > 0;
  const list = useLoad(async () => (on ? (must(await sb.from("goal_tasks").select("goal_id").eq("task_id", task)) as { goal_id: string }[]).map((g) => g.goal_id) : []), `task-goals:${task}:${on}`);
  const picked = list.data ?? [];
  if (!on) return null;
  async function put(to: string[]) {
    const add = to.filter((g) => !picked.includes(g)), drop = picked.filter((g) => !to.includes(g));
    list.set(() => to);
    const { error } = await withRetry(() => (add.length ? sb.from("goal_tasks").upsert(add.map((goal_id) => ({ goal_id, workspace_id: ws.id, task_id: task })), { onConflict: "goal_id,task_id", ignoreDuplicates: true }) : sb.from("goal_tasks").delete().eq("task_id", task).in("goal_id", drop)));
    if (error) notify(plainError(error.message, "Couldn't save the goals"));
    list.reload();
    onChanged();
    return !error;
  }
  return <GoalsField names={names} locked={locked || !list.data} picked={picked} onSave={put} />;
}
export function GoalsField({ names, picked, locked, onSave }: { names: GoalName[]; picked: string[]; locked?: boolean; onSave: (v: string[]) => Promise<boolean> }) {
  const inside = names.filter((g) => picked.includes(g.id));
  return <Several name="goals" label="Goals" empty="None" placeholder="Find a goal" locked={locked} picked={inside.map((g) => g.id)} choices={names.filter((g) => !goalClosed(g.state) || picked.includes(g.id)).map((g) => ({ value: g.id, label: g.name, look: <span className="wrap-anywhere">{g.name}</span> }))} show={<span className="flex flex-wrap gap-1">{inside.map((g) => <Badge key={g.id} tone={goalStateOf(g.state).tone}>{g.name}</Badge>)}</span>} onSave={onSave} />;
}

const BARE = "!bg-transparent !shadow-none";
/** How often a task that came from a repeating one comes again. */
function Repeats({ id }: { id: string }) {
  const { sb } = useApp();
  const r = useLoad(async () => (await sb.from("task_repeats").select("every, step, days, start_on, paused_at").eq("id", id).maybeSingle()).data as (Pick<Repeating, "every" | "step" | "days" | "start_on" | "paused_at">) | null, `repeat:${id}`);
  return r.data ? <LinkField name="repeats" label="Repeats"><span className="flex min-h-8 items-center px-1 text-[13px]">{repeatText(r.data)}{r.data.paused_at ? ", paused" : ""}</span></LinkField> : null;
}

/** Several values from a menu that stays open: each tick saves. */
export function Several({ name, icon, required, label, empty, placeholder, picked, choices, show, add = false, locked = false, openWith, anchor, onSave }: { name: string; icon?: string; required?: boolean; label: string; empty: string; placeholder: string; picked: string[]; choices: Choice[]; show: React.ReactNode; add?: boolean; locked?: boolean; /** Opens something else than the menu, from `anchor`. */ openWith?: () => void; anchor?: React.RefObject<HTMLButtonElement | null>; /** Also hears what was shown before, for a list that others change too. */ onSave: (v: string[], was: string[]) => Promise<boolean> }) {
  const own = useRef<HTMLButtonElement>(null);
  const at = anchor ?? own;
  const [open, setOpen] = useState(false);
  // What was ticked shows at once, before the task comes back with it.
  const [now, setNow] = useState<string[] | null>(null);
  const value = open && now ? now : picked;
  const put = async (next: string[]) => {
    setNow(next);
    if (!(await onSave(next, value))) setNow(null);
  };
  return (
    <LinkField name={name} label={label} icon={icon} required={required}>
      <button ref={at} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} disabled={locked} onClick={() => { if (openWith) return openWith(); setNow(null); setOpen(true); }} className="min-h-8 w-full rounded-md py-1 text-left text-[13px] outline-none enabled:hover:bg-hover disabled:cursor-default focus-visible:shadow-focus">
        {picked.length ? show : <span className="text-faint">{empty}</span>}
      </button>
      {open ? (
        <ChoiceMenu
          anchor={at}
          label={label}
          multi
          placeholder={placeholder}
          choices={[...choices, ...value.filter((v) => !choices.some((c) => c.value === v)).map((v) => ({ value: v, label: v, look: <Badge>{v}</Badge> }))]}
          picked={value}
          onPick={(v) => void put(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])}
          onAdd={add ? (text) => void put([...value, text.slice(0, 40)]) : undefined}
          onClear={() => void put([])}
          onClose={() => setOpen(false)}
          onTab={() => setOpen(false)}
        />
      ) : null}
    </LinkField>
  );
}
