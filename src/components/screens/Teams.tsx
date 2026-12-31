"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ChoiceMenu } from "../CellPicker";
import { askConfirm } from "../Dialogs";
import { EditableField } from "../EditableField";
import { useTeamChoices } from "../FieldColumns";
import { CheckSquare, Folder, LayoutGrid, LinkIcon, MoreHorizontal, PageText, Palette, Plus, Star, Tag, Trash, User, Users, X } from "../Icons";
import { listError } from "../ListTools";
import { Modal } from "../Overlay";
import { FieldGroup, Menu } from "../RecordBits";
import { Select } from "../Select";
import { Avatar, Badge, Button, Empty, ErrorNote, Field, IconButton, Input, Loading, must, Page, TabNav, useAddressTab, useApp, useLoad } from "../ui";
import { notify, useHidden } from "../Undo";
import { useFavorites } from "../useFavorites";
import type { ProjectStatus, Tone } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { dropRows, setRow, StageTag, TEAM, useStages, type Team } from "./aboveBits";
import { TasksAcross } from "./AllTasks";
import { Part, PLAN_PAGE, ROW, ROW_END } from "./Cycles";
import { loadProgress, ProgressBar, ProjectIcon, TeamIcon } from "./projectBits";
import { COLORS } from "./ProjectSettings";
import { ProjectTabs } from "./ProjectPlaces";
import { copyLink } from "./quoteBits";
import { saveError } from "./shared";
import { Faces, mateChoices, nameIn } from "./taskBits";
import { PagesOf } from "./Wiki";

type Listed = Team & { team_members: { user_id: string }[]; team_projects: { project_id: string }[] };

export function TeamsScreen() {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const team = useTeamChoices(sb, ws.id);
  const [adding, setAdding] = useState(false);
  const list = useLoad(async () => must(await sb.from("teams").select(`${TEAM}, team_members(user_id), team_projects(project_id)`).eq("workspace_id", ws.id).order("name").order("id")) as unknown as Listed[], `${ws.id}:teams`, `scr:${ws.id}:teams`);
  const rows = list.data?.filter((t) => !hidden.has(t.id)) ?? null;
  const within = (t: Listed) => t.team_members.some((m) => m.user_id === session.user.id);
  const admin = ws.role !== "member";
  const button = admin ? <Button onClick={() => setAdding(true)}><Plus size={14} /> New team</Button> : null;
  return (
    <Page icon={<Folder size={14} />} title="Projects" flush actions={button} tabs={<ProjectTabs value="teams" />}>
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : !rows ? <Loading shape="table" /> : !rows.length ? (
        <Empty figure="format" title="No teams yet" action={button}>{admin ? "A team has its own projects, tasks and pages, like Design or Paid ads." : "Owners and admins can add teams."}</Empty>
      ) : (
        <ul className="px-(--gutter)">
          {/* Your own teams first. */}
          {[...rows].sort((a, b) => Number(within(b)) - Number(within(a))).map((t) => (
            <li key={t.id} className={ROW}>
              <button type="button" onClick={() => router.push(`/projects/teams/${t.id}`)} className="flex min-w-0 flex-1 basis-56 items-start gap-2 text-left">
                <span className="flex h-5 items-center"><TeamIcon team={t} /></span>
                <span className="min-w-0"><span className="block font-medium wrap-anywhere hover:underline">{t.name}</span>{t.about ? <span className="line-clamp-2 block text-[12px] wrap-anywhere text-muted">{t.about}</span> : null}</span>
              </button>
              {within(t) ? <Badge>Your team</Badge> : null}
              {t.lead_id ? <span className="text-[12px] text-muted">Led by {nameIn(team, t.lead_id)}</span> : null}
              <span className="text-[12px] text-muted tabular-nums">{t.team_projects.length === 1 ? "1 project" : `${t.team_projects.length} projects`}</span>
              {t.team_members.length ? <Faces who={t.team_members.map((m) => m.user_id)} team={team} /> : <span className="text-[12px] text-faint">Nobody in it</span>}
            </li>
          ))}
        </ul>
      )}
      {adding ? <NewTeam taken={rows?.length ?? 0} onClose={() => setAdding(false)} onMade={(id) => router.push(`/projects/teams/${id}`)} /> : null}
    </Page>
  );
}

function NewTeam({ taken, onClose, onMade }: { taken: number; onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const [v, setV] = useState({ name: "", color: COLORS[taken % COLORS.length]!.value as Tone, lead_id: null as string | null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    if (busy) return;
    if (!v.name.trim()) return setError("Name required");
    setBusy(true);
    const { data, error: e } = await sb.from("teams").insert({ workspace_id: ws.id, ...v }).select("id").single();
    if (!e) return onMade((data as { id: string }).id);
    setBusy(false);
    setError(saveError(e.message));
  }
  return (
    <Modal title="New team" submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void add()}>Create</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name"><Input aria-label="Name" autoFocus maxLength={80} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field icon={<User />} label="Lead"><Select ariaLabel="Lead" value={v.lead_id ?? ""} onChange={(id) => setV({ ...v, lead_id: id || null })} options={[{ value: "", label: "Nobody" }, ...team.map((m) => ({ value: m.value, label: m.label }))]} /></Field>
          <Field icon={<Palette />} label="Color"><Select ariaLabel="Color" value={v.color} onChange={(color) => setV({ ...v, color })} options={COLORS} /></Field>
        </div>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

type Tab = "overview" | "work" | "pages";
type Inside = { id: string; name: string; key: string; color: Tone; private: boolean; status: ProjectStatus; stage_id: string | null; archived_at: string | null };
/** One team: its people and projects, all of its tasks in one list, and pages only it can open. */
export function TeamScreen({ id, asked }: { id: string; asked?: string }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const team = useTeamChoices(sb, ws.id);
  const fav = useFavorites();
  const [tab, setTab] = useAddressTab<Tab>(`/projects/teams/${id}`, ["overview", "work", "pages"], "overview", asked);
  const rec = useLoad(async () => {
    const [one, members, projects, pages] = await Promise.all([
      sb.from("teams").select(TEAM).eq("id", id).maybeSingle(),
      sb.from("team_members").select("user_id").eq("team_id", id).order("created_at"),
      sb.from("team_projects").select("projects(id, name, key, color, private, status, stage_id, archived_at)").eq("team_id", id).order("created_at"),
      sb.from("page_collections").select("id").eq("team_id", id).maybeSingle(),
    ]);
    return { t: must(one) as Team | null, members: (must(members) as { user_id: string }[]).map((m) => m.user_id), projects: (must(projects) as unknown as { projects: Inside | null }[]).flatMap((x) => (x.projects ? [x.projects] : [])), pages: (must(pages) as { id: string } | null)?.id ?? null };
  }, `team:${id}`, `scr:team:${id}`);
  const back = { label: "Teams", onClick: () => router.push("/projects/teams") };
  const t = rec.data?.t;
  if (rec.data && !t) return <Page icon={<Users size={14} />} title="Team" back={back}><Empty figure="padlock" title="This team isn't available" action={<Button onClick={back.onClick}>Open teams</Button>} /></Page>;
  if (!rec.data || !t) return <Page icon={<Users size={14} />} title="Team" back={back}>{rec.error ? <ErrorNote message={rec.error} /> : <Loading shape="record" />}</Page>;
  const me = session.user.id, admin = ws.role !== "member", leads = admin || t.lead_id === me;
  const inside = admin || rec.data.members.includes(me);
  const starred = fav.has("team", id);
  const put = async (patch: Partial<Team>) => { try { await setRow(sb, "teams", id, patch); } catch (e) { notify(plainError(e, "Couldn't save")); return false; } rec.reload(); return true; };
  async function remove() {
    if (!(await askConfirm(`Delete “${t!.name}”?`, { body: "Its projects and tasks stay. People who only had a private project through this team can't open it anymore. Pages of this team in the trash are deleted for good.", ok: "Delete", danger: true }))) return;
    // Not later, like other deletes: with pages still in it, a team can't go, and that's said right here.
    try { await dropRows(sb, "teams", [id]); } catch (e) { return notify(plainError(e, "Couldn't delete the team")); }
    notify(`Deleted ${t!.name}`);
    router.push("/projects/teams");
  }
  const frame = {
    back, icon: <TeamIcon team={t} />, title: t.name, flush: true, onRename: leads ? (name: string) => void put({ name }) : undefined,
    tabs: inside ? <TabNav<Tab> look="line" label="Team" value={tab} onChange={setTab} tabs={[{ value: "overview", label: "Overview", icon: <LayoutGrid /> }, { value: "work", label: "Work", icon: <CheckSquare /> }, { value: "pages", label: "Pages", icon: <PageText /> }]} /> : undefined,
  };
  const menu = (
    <Menu label="More actions" icon={<MoreHorizontal size={16} />} items={[
      { label: starred ? "Remove from favorites" : "Add to favorites", icon: <Star size={14} />, onClick: () => void fav.toggle("team", id).catch((e) => listError(String(e.message))) },
      { label: "Copy link", icon: <LinkIcon size={14} />, onClick: () => void copyLink(`${window.location.origin}/projects/teams/${id}`) },
      ...(admin ? [{ label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() }] : []),
    ]} />
  );
  if (inside && tab === "work") {
    const open = rec.data.projects.filter((p) => !p.archived_at);
    return <TasksAcross key={id} of={{ id, projects: open, members: rec.data.members }}>{(x) => <Page {...frame} actions={<>{menu}{x.actions}</>} toolbar={x.toolbar}>{x.body}</Page>}</TasksAcross>;
  }
  return <Page {...frame} actions={menu}>{inside && tab === "pages" && rec.data.pages ? <PagesOf of={{ collection: rec.data.pages }} lead={t.lead_id} /> : <Overview t={t} members={rec.data.members} projects={rec.data.projects} leads={leads} team={team} put={put} reload={rec.reload} />}</Page>;
}

function Overview({ t, members, projects, leads, team, put, reload }: { t: Team; members: string[]; projects: Inside[]; leads: boolean; team: { value: string; label: string }[]; put: (patch: Partial<Team>) => Promise<boolean>; reload: () => void }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const { stages } = useStages();
  const [picking, setPicking] = useState<"people" | "project" | null>(null);
  const people = useRef<HTMLSpanElement>(null), place = useRef<HTMLSpanElement>(null);
  const me = session.user.id;
  const each = useLoad(() => loadProgress(sb, ws), `${ws.id}:progress`, `scr:${ws.id}:progress`);
  // Whoever leads a project can link it too, and a private one only its own lead, owners and admins.
  const names = useLoad(async () => must(await sb.from("projects").select("id, name, private, lead_id").eq("workspace_id", ws.id).is("archived_at", null).order("name").limit(1000)) as { id: string; name: string; private: boolean; lead_id: string | null }[], `${ws.id}:project-leads`);
  const runs = (p: { private: boolean; lead_id: string | null }) => ws.role !== "member" || p.lead_id === me || (leads && !p.private);
  const free = (names.data ?? []).filter((p) => runs(p) && !projects.some((x) => x.id === p.id));
  async function run(what: () => PromiseLike<{ error: { message: string } | null }>, done?: string) {
    const { error } = await withRetry(what);
    if (error && !/duplicate key/.test(error.message)) notify(/row-level security/.test(error.message) ? "Only the team's lead, owners and admins can do this" : plainError(error.message, "Couldn't save"));
    else if (done) notify(done);
    reload();
  }
  async function out(who: string) {
    if (who === me && !(await askConfirm(`Leave “${t.name}”?`, { body: "You can't open its pages and private projects anymore, unless you're in them another way.", ok: "Leave", danger: true }))) return;
    await run(() => sb.from("team_members").delete().eq("team_id", t.id).eq("user_id", who));
  }
  return (
    <div className="lg:grid lg:min-h-full lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className={PLAN_PAGE}>
        <Part icon={<Folder />} title="Projects" count={projects.length || undefined} action={free.length ? <span ref={place}><Button variant="ghost" aria-haspopup="dialog" aria-expanded={picking === "project"} onClick={() => setPicking("project")}><Plus size={13} /> Add project</Button></span> : null}>
          {!projects.length ? <p className="py-3 text-[13px] text-muted">Everyone in the team can open the projects added here, private ones too.</p> : (
            <ul>
              {projects.map((x) => (
                <li key={x.id} className={ROW}>
                  <button type="button" onClick={() => router.push(`/projects/${x.id}`)} className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-left"><ProjectIcon project={x} /><span className="font-medium wrap-anywhere hover:underline">{x.name}</span></button>
                  {x.archived_at ? <Badge>Archived</Badge> : <StageTag p={x} stages={stages} />}
                  <span className="w-40 text-[12px]"><ProgressBar p={each.data?.get(x.id)} /></span>
                  {leads || names.data?.find((p) => p.id === x.id)?.lead_id === me ? <span className={ROW_END}><IconButton label={`Take out ${x.name}`} align="end" className="size-8" onClick={() => void run(() => sb.from("team_projects").delete().eq("team_id", t.id).eq("project_id", x.id))}><X size={14} /></IconButton></span> : null}
                </li>
              ))}
            </ul>
          )}
        </Part>
        <Part icon={<Users />} title="People" count={members.length || undefined} action={leads ? <span ref={people}><Button variant="ghost" aria-haspopup="dialog" aria-expanded={picking === "people"} onClick={() => setPicking("people")}><Plus size={13} /> Add people</Button></span> : null}>
          {!members.length ? <p className="py-3 text-[13px] text-muted">Nobody is in this team yet.</p> : (
            <ul>
              {members.map((m) => (
                <li key={m} className={ROW}>
                  <span className="flex min-w-0 flex-1 items-center gap-2.5"><Avatar label={nameIn(team, m)} size={20} /><span className="wrap-anywhere">{nameIn(team, m)}</span></span>
                  {m === t.lead_id ? <Badge tone="violet">Lead</Badge> : null}
                  {leads || m === me ? <span className={ROW_END}><IconButton label={m === me ? "Leave the team" : `Take ${nameIn(team, m)} out`} align="end" className="size-8" onClick={() => void out(m)}><X size={14} /></IconButton></span> : null}
                </li>
              ))}
            </ul>
          )}
        </Part>
      </div>
      <aside className="border-line-light max-lg:border-t lg:border-l lg:pt-2">
        <FieldGroup id="team:details" title="Details">
          <EditableField wrap label="Lead" fieldKey="owner_id" type="user" readOnly={!leads} people={team} value={t.lead_id} onSave={(x) => put({ lead_id: x ? String(x) : null })} />
          <EditableField wrap required label="Color" fieldKey="color" type="select" readOnly={!leads} options={COLORS.map((c) => c.label)} value={COLORS.find((c) => c.value === t.color)?.label ?? null} onSave={(x) => put({ color: COLORS.find((c) => c.label === x)?.value })} />
          <EditableField wrap label="Description" fieldKey="description" type="long_text" readOnly={!leads} value={t.about || null} onSave={(x) => put({ about: String(x ?? "").slice(0, 2000) })} />
        </FieldGroup>
      </aside>
      {picking === "project" ? <ChoiceMenu anchor={place} label="Project to add" placeholder="Find a project" choices={free.map((x) => ({ value: x.id, label: x.name, look: <span className="min-w-0 wrap-anywhere">{x.name}</span> }))} picked={[]} onPick={(x) => { setPicking(null); void run(() => sb.from("team_projects").insert({ team_id: t.id, workspace_id: ws.id, project_id: x })); }} onClose={() => setPicking(null)} onTab={() => setPicking(null)} /> : null}
      {picking === "people" ? <ChoiceMenu anchor={people} label="People to add" placeholder="Find a teammate" choices={mateChoices(team.filter((m) => !members.includes(m.value)))} picked={[]} onPick={(x) => { setPicking(null); void run(() => sb.from("team_members").insert({ team_id: t.id, workspace_id: ws.id, user_id: x })); }} onClose={() => setPicking(null)} onTab={() => setPicking(null)} /> : null}
    </div>
  );
}
