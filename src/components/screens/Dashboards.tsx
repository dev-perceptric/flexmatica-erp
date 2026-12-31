"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useTeamChoices } from "../FieldColumns";
import { askConfirm } from "../Dialogs";
import { ArrowDown, ArrowUp, ChartColumn, Copy, ExternalLink, LayoutDashboard, LinkIcon, MoreHorizontal, Pencil, Plus, Printer, Refresh, Trash, Users } from "../Icons";
import { Modal } from "../Overlay";
import { Printed } from "../Printed";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Badge, Button, Empty, ErrorNote, Field, IconButton, Input, Loading, must, Page, Segmented, Switch, TextArea, timeAgo, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { fmtDay } from "@/lib/format";
import { plainError, withRetry } from "@/lib/retry";
import { datesOf, DIMS, engine, KINDS, MEASURES, newWidget, readWidget, show, sinceOf, SPANS, STARTER, titleOf, WHICH, type Dim, type Engine, type Facts, type Filter, type Measure, type Span, type Widget } from "@/lib/work";
import { Values } from "./ProjectRules";
import { copyLink } from "./quoteBits";
import { ReportTabs } from "./Reports";
import { saveError } from "./shared";
import { nameIn } from "./taskBits";
import { Board, GRID, WidgetView, WIDTH } from "./WidgetView";
import { useHomes } from "./Work";

type Row = { id: string; owner_id: string | null; name: string; team: boolean; projects: string[]; period: Span; widgets: unknown[]; is_on: boolean; edited_at: string };
const ROW = "id, owner_id, name, team, projects, period, widgets, is_on, edited_at";
/** The parts someone edits, saved together. */
type Draft = { name: string; projects: string[]; period: Span; widgets: Widget[] };

export function DashboardList() {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const team = useTeamChoices(sb, ws.id);
  const [adding, setAdding] = useState(false);
  const list = useLoad(async () => must(await sb.from("dashboards").select(ROW).eq("workspace_id", ws.id).order("name")) as Row[], `dashboards:${ws.id}`);
  const rows = list.data?.filter((d) => !hidden.has(d.id));
  const add = <Button onClick={() => setAdding(true)}><Plus size={14} /> New dashboard</Button>;
  async function copy(d: Row) {
    const { data, error } = await sb.from("dashboards").insert({ workspace_id: ws.id, name: `${d.name.slice(0, 73)} (copy)`, projects: d.projects, period: d.period, widgets: d.widgets }).select("id").single();
    if (error) return notify(plainError(error.message, "Couldn't copy it"));
    router.push(`/reports/dashboards/${(data as { id: string }).id}`);
  }
  return (
    <Page icon={<ChartColumn size={14} />} title="Reports" flush tabs={<ReportTabs tab="dashboards" />} actions={rows?.length ? add : undefined}>
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : !rows ? <Loading shape="table" /> : !rows.length ? (
        <Empty figure="plot" title="No dashboards yet" action={add}>Put the charts and numbers you look at most on one page, for you or for the whole team.</Empty>
      ) : (
        <ul className="divide-y divide-line-light">
          {rows.map((d) => {
            const mine = d.owner_id === session.user.id;
            return (
              <li key={d.id} className="relative flex min-h-12 flex-wrap items-center gap-x-5 gap-y-1 py-2 pr-[calc(var(--gutter)+40px)] pl-(--gutter) text-[13px]">
                <button type="button" onClick={() => router.push(`/reports/dashboards/${d.id}`)} className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-left font-medium hover:underline"><LayoutDashboard size={14} className="text-muted" /><span className="min-w-0 wrap-anywhere">{d.name}</span></button>
                <Seen d={d} />
                <span className="text-[12px] text-faint">Made by {mine ? "you" : nameIn(team, d.owner_id)}, changed {timeAgo(d.edited_at)}</span>
                <span className="absolute top-2 right-(--gutter)">
                  <Menu label={`Actions for ${d.name}`} icon={<MoreHorizontal size={16} />} items={[
                    { label: "Make a copy", icon: <Copy size={14} />, onClick: () => void copy(d) },
                    ...(mine || ws.role !== "member" ? [{ label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => remove(d) }] : []),
                  ]} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {adding ? <NewDashboard onClose={() => setAdding(false)} onMade={(id) => router.push(`/reports/dashboards/${id}?edit=1`)} /> : null}
    </Page>
  );
  function remove(d: Row) { deleteLater(`Deleted ${d.name}`, [d.id], async () => { const { error } = await sb.from("dashboards").delete().eq("id", d.id); if (error) throw new Error(error.message); }, list.reload); }
}
const Seen = ({ d }: { d: Pick<Row, "team" | "is_on"> }) => (d.is_on ? <Badge tone="amber">Anyone with the link</Badge> : d.team ? <Badge tone="sky">Team</Badge> : <Badge>Only you</Badge>);

function NewDashboard({ onClose, onMade }: { onClose: () => void; onMade: (id: string) => void }) {
  const { sb, ws } = useApp();
  const [name, setName] = useState("");
  const [from, setFrom] = useState<"start" | "blank">("start");
  const [team, setTeam] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    if (busy) return;
    if (!name.trim()) return setError("Name required");
    setBusy(true);
    const { data, error: e } = await sb.from("dashboards").insert({ workspace_id: ws.id, name: name.trim(), team, widgets: from === "start" ? STARTER.map(newWidget) : [] }).select("id").single();
    setBusy(false);
    if (e) return setError(saveError(e.message));
    onMade((data as { id: string }).id);
  }
  return (
    <Modal title="New dashboard" submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void add()}>Add dashboard</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input aria-label="Name" autoFocus maxLength={80} placeholder="Weekly overview" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Start with"><Segmented value={from} onChange={setFrom} options={[{ value: "start", label: "An overview" }, { value: "blank", label: "Nothing" }]} /></Field>
        <label className="flex items-center gap-2 text-[13px]"><Switch label="Share with the team" on={team} onChange={setTeam} /> Share with the team</label>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

export function DashboardScreen({ id, fresh }: { id: string; /** A new one opens ready to change. */ fresh: boolean }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const homes = useHomes();
  const rec = useLoad(async () => { const { data, error } = await sb.from("dashboards").select(ROW).eq("id", id).eq("workspace_id", ws.id).maybeSingle(); if (error) throw new Error(error.message); return { d: data as Row | null }; }, `dashboard:${id}`);
  const d = rec.data?.d ?? null;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [opened, setOpened] = useState(false);
  const [other, setOther] = useState<Span | null>(null);
  const [form, setForm] = useState<{ at: number | null; w: Widget } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);
  const saved = useMemo<Draft | null>(() => (d ? { name: d.name, projects: d.projects, period: d.period, widgets: d.widgets.map(readWidget) } : null), [d]);
  const manages = !!d && (d.owner_id === session.user.id || (d.team && ws.role !== "member"));
  if (fresh && saved && manages && !opened) { setOpened(true); setDraft(saved); }
  const now = draft ?? saved;
  const span = draft ? draft.period : (other ?? saved?.period ?? "30");
  const deep = !!draft || !!now?.widgets.some((w) => w.kind === "progress");
  const facts = useLoad(async () => {
    if (!now) return null;
    const { data: today, error } = await sb.rpc("agency_today", { p_ws: ws.id });
    if (error) throw new Error(error.message);
    // While it's being changed, any widget can be added, so everything is there.
    const since = deep ? sinceOf([readWidget({ kind: "progress" })], span, today as string) : sinceOf(now.widgets, span, today as string);
    return { span, facts: must(await sb.rpc("work_load", { p_ws: ws.id, p_projects: now.projects, p_since: since })) as Facts };
  }, `dashboard-facts:${id}:${now ? now.projects.join() : ""}:${deep ? "all" : span}:${!!now}`);
  const e = useMemo(() => (facts.data ? engine(facts.data.facts) : null), [facts.data]);
  // Until the facts of another period are there, the numbers of the one before stay.
  const shownSpan = deep ? span : (facts.data?.span ?? span);
  const widgets = now?.widgets;
  const shown = useMemo(() => (e && widgets ? widgets.map((w) => show(e, w, shownSpan)) : null), [e, widgets, shownSpan]);
  const changed = !!draft && JSON.stringify(draft) !== JSON.stringify(saved);
  useEffect(() => {
    if (!changed) return;
    const warn = (x: BeforeUnloadEvent) => x.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);
  const drop = async () => !changed || (await askConfirm("Discard your changes?", { body: "What you changed here won't be saved.", ok: "Discard", danger: true }));
  const back = { label: "Dashboards", onClick: () => void drop().then((ok) => { if (ok) router.push("/reports/dashboards"); }) };
  if (!d || !now) return <Page icon={null} title={rec.data ? "Not found" : ""} back={back}>{rec.error ? <ErrorNote message={rec.error} /> : rec.data ? <Empty figure="query" title="Dashboard not found" action={<Button onClick={back.onClick}>All dashboards</Button>} /> : <Loading />}</Page>;

  const change = (widgets: Widget[]) => draft && setDraft({ ...draft, widgets });
  const move = (from: number, to: number) => { if (!draft || from === to || to < 0 || to >= draft.widgets.length) return; const all = [...draft.widgets]; const [w] = all.splice(from, 1); all.splice(to, 0, w!); change(all); };
  async function save() {
    if (!draft || busy) return;
    if (!draft.name.trim()) return notify("Name required");
    setBusy(true);
    // Only over the version this started from, so nobody's changes disappear.
    const { data, error } = await withRetry(() => sb.from("dashboards").update({ ...draft, name: draft.name.trim() }).eq("id", id).eq("edited_at", d!.edited_at).select(ROW).maybeSingle());
    setBusy(false);
    if (error) return notify(saveError(error.message));
    if (!data) {
      if (await askConfirm("Someone else changed this dashboard", { body: "Load their version, and what you changed here is lost. Or go back and copy what you need first.", ok: "Load their version" })) { setDraft(null); rec.reload(); }
      return;
    }
    setDraft(null);
    setOther(null);
    if (fresh) window.history.replaceState(null, "", `/reports/dashboards/${id}`);
    rec.reload();
  }
  async function cancel() {
    if (await drop()) setDraft(null);
  }
  const r = e ? datesOf(shownSpan, e.f.today) : null;
  const dates = r ? `${fmtDay(r.from, { year: true })} to ${fmtDay(r.to, { year: true })}` : "";
  const gone = now.projects.filter((p) => !homes.some((h) => h.id === p)).length;
  return (
    <Page
      icon={<LayoutDashboard size={14} />}
      title={draft ? "Edit dashboard" : d.name}
      back={back}
      badge={draft ? undefined : <Seen d={d} />}
      actions={draft ? <><Button variant="ghost" onClick={() => void cancel()}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save dashboard</Button></> : (
        <>
          <IconButton label="Save as PDF" align="end" onClick={() => window.print()}><Printer size={15} /></IconButton>
          {manages ? <><Button variant="ghost" onClick={() => setSharing(true)}><Users size={14} /> Share</Button><Button onClick={() => setDraft(saved)}><Pencil size={14} /> Edit</Button></> : null}
        </>
      )}
    >
      <div className="@container space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          {draft ? <Field label="Name"><Input aria-label="Name" maxLength={80} value={draft.name} onChange={(x) => setDraft({ ...draft, name: x.target.value })} /></Field> : null}
          {draft ? <div className="w-64 max-w-full"><Field label="Projects"><Values label="Projects" empty="All projects" choices={homes.map((h) => ({ value: h.id, label: h.name, look: <span className="wrap-anywhere">{h.name}</span> }))} picked={draft.projects} onChange={(projects) => setDraft({ ...draft, projects })} /></Field></div> : null}
          {draft ? <Field label="Period"><Select ariaLabel="Period" value={draft.period} onChange={(period) => setDraft({ ...draft, period })} options={SPANS} /></Field> : <Select ariaLabel="Period" value={span} onChange={(v) => setOther(v)} options={SPANS} />}
          {draft ? null : <span className="self-center text-[13px] text-muted">{dates}</span>}
          {!draft && gone && homes.length ? <span className="self-center text-[13px] text-muted">{gone === 1 ? "1 project isn't open to you" : `${gone} projects aren't open to you`}</span> : null}
          {draft ? <Button variant="ghost" disabled={draft.widgets.length >= 30} onClick={() => setForm({ at: null, w: newWidget({ kind: "number" }) })}><Plus size={14} /> Add widget</Button> : null}
        </div>
        {rec.error || facts.error ? <ErrorNote message={rec.error || facts.error} /> : null}
        {!shown || !e ? <Loading /> : !shown.length ? <Empty compact figure="plot" title="Nothing on it yet" action={draft ? <Button onClick={() => setForm({ at: null, w: newWidget({ kind: "number" }) })}><Plus size={14} /> Add widget</Button> : manages ? <Button onClick={() => setDraft(saved)}><Pencil size={14} /> Edit dashboard</Button> : undefined}>{draft ? "Start with a number or a chart." : "Numbers and charts about your projects go here."}</Empty> : (
          <div className={GRID}>
            {shown.map((w, i) => (
              <section
                key={w.id}
                aria-label={w.title || "Text"}
                draggable={!!draft}
                onDragStart={(x) => { setDragged(i); x.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(x) => { if (dragged != null) x.preventDefault(); }}
                onDrop={(x) => { x.preventDefault(); if (dragged != null) move(dragged, i); setDragged(null); }}
                onDragEnd={() => setDragged(null)}
                className={`relative min-w-0 rounded-lg bg-panel p-4 shadow-card ${WIDTH[w.wide]} ${draft ? "cursor-grab" : ""} ${dragged === i ? "opacity-50" : ""}`}
              >
                {w.title || draft ? <div className={`mb-3 flex min-h-5 items-start justify-between gap-2 ${draft ? "pr-8" : ""}`}><h2 className="min-w-0 text-[13px] font-medium wrap-anywhere">{w.title || "Text"}</h2></div> : null}
                {draft ? (
                  <span className="absolute top-2.5 right-2">
                    <Menu label={`Actions for ${w.title || "Text"}`} icon={<MoreHorizontal size={16} />} items={[
                      { label: "Edit", icon: <Pencil size={14} />, onClick: () => setForm({ at: i, w: draft.widgets[i]! }) },
                      ...(i > 0 ? [{ label: "Move earlier", icon: <ArrowUp size={14} />, onClick: () => move(i, i - 1) }] : []),
                      ...(i < draft.widgets.length - 1 ? [{ label: "Move later", icon: <ArrowDown size={14} />, onClick: () => move(i, i + 1) }] : []),
                      ...(draft.widgets.length < 30 ? [{ label: "Make a copy", icon: <Copy size={14} />, onClick: () => change(draft.widgets.toSpliced(i + 1, 0, newWidget(draft.widgets[i]!))) }] : []),
                      { label: "Remove", icon: <Trash size={14} />, danger: true, onClick: () => change(draft.widgets.filter((_, x) => x !== i)) },
                    ]} />
                  </span>
                ) : null}
                <WidgetView w={w} onTask={draft ? undefined : (t) => router.push(`/tasks/${t}`)} />
              </section>
            ))}
          </div>
        )}
      </div>
      {form && e && draft ? <WidgetForm e={e} span={span} was={form.at != null} start={form.w} onClose={() => setForm(null)} onDone={(w) => { change(form.at == null ? [...draft.widgets, w] : draft.widgets.map((x, i) => (i === form.at ? w : x))); setForm(null); }} /> : null}
      {sharing ? <ShareForm d={d} mine={d.owner_id === session.user.id} onClose={() => setSharing(false)} onChanged={rec.reload} /> : null}
      {shown && !draft ? <Printed>{() => <div className="space-y-5"><div><h1 className="text-[22px] font-semibold wrap-anywhere">{d.name}</h1><p className="text-[13px] text-muted">{ws.name}, {dates}</p></div><Board widgets={shown} /></div>}</Printed> : null}
    </Page>
  );
}

/** Who sees a dashboard: its maker, the team, and anyone with its link. */
function ShareForm({ d, mine, onClose, onChanged }: { d: Row; mine: boolean; onClose: () => void; onChanged: () => void }) {
  const { sb } = useApp();
  const link = useLoad(async () => { const { data, error } = await sb.rpc("dashboard_link", { p_id: d.id }); if (error) throw new Error(error.message); return { token: data as string | null }; }, `dashboard-link:${d.id}:${d.is_on}:${d.team}`);
  const url = link.data?.token ? `${window.location.origin}/d/${link.data.token}` : "";
  async function team(on: boolean) {
    if (!on && !(await askConfirm(mine ? "Keep this dashboard to yourself?" : "Stop sharing with the team?", { body: `${mine ? "Nobody else" : "Only its maker"} sees it from now on${d.is_on ? ", and its link stops working" : ""}.`, ok: "Stop sharing" }))) return;
    const { error } = await sb.rpc("dashboard_team", { p_id: d.id, p_on: on });
    if (error) notify(plainError(error.message, "Couldn't save"));
    onChanged();
    if (!on && !mine) onClose();
  }
  async function set(args: object) {
    const { error } = await sb.rpc("dashboard_link", { p_id: d.id, ...args });
    if (error) notify(plainError(error.message, "Couldn't save"));
    link.reload();
    onChanged();
  }
  return (
    <Modal title="Share dashboard" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4 text-[13px]">
        <label className="flex items-start gap-2"><Switch label="The team" on={d.team} onChange={(on) => void team(on)} /><span><span className="block font-medium">The team</span><span className="block text-muted">Everyone sees the numbers of the projects they can open.</span></span></label>
        <label className="flex items-start gap-2"><Switch label="Anyone with the link" on={d.is_on} disabled={!d.team} onChange={(on) => void set({ p_on: on })} /><span><span className="block font-medium">Anyone with the link</span><span className="block text-muted">{d.team ? "They see the numbers its maker sees, private projects too, and the names of tasks and people on it." : "Share it with the team first."}</span></span></label>
        {url ? <div className="space-y-2"><Input aria-label="Link" readOnly value={url} onFocus={(e) => e.target.select()} /><div className="flex flex-wrap gap-2"><Button variant="ghost" onClick={() => void copyLink(url)}><LinkIcon size={13} /> Copy link</Button><Button variant="ghost" onClick={() => window.open(url, "_blank", "noopener")}><ExternalLink size={13} /> Open</Button><Button variant="ghost" onClick={async () => { if (await askConfirm("Replace the link?", { body: "The old link stops working at once.", ok: "Replace link" })) { await set({ p_new: true }); notify("The old link no longer works"); } }}><Refresh size={13} /> Replace link</Button></div></div> : null}
        {link.error ? <ErrorNote message={link.error} /> : null}
      </div>
    </Modal>
  );
}

const plain = (all: { key: string; label: string }[]) => all.map((k) => ({ value: k.key, label: k.label, look: <span className="wrap-anywhere">{k.label}</span> }));
/** One widget, with what it looks like while it's being made. */
function WidgetForm({ e, span, was, start, onClose, onDone }: { e: Engine; span: Span; was: boolean; start: Widget; onClose: () => void; onDone: (w: Widget) => void }) {
  const [w, setW] = useState(start);
  const [error, setError] = useState("");
  const set = (patch: Partial<Widget>) => setW({ ...w, ...patch });
  const filter = (i: number, patch: Partial<Filter>) => set({ filters: w.filters.map((f, x) => (x === i ? { ...f, ...patch } : f)) });
  const measured = w.kind === "number" || w.kind === "ranking" || (w.kind === "over" && !w.flow);
  const grouped = w.kind === "ranking" || w.kind === "progress" || w.kind === "table";
  const rows = grouped || w.kind === "tasks";
  const dims = DIMS.map((x) => ({ value: x.value, label: x.label }));
  function done() {
    if (w.kind === "text" && !w.text.trim() && !w.title.trim()) return setError("Write something first");
    onDone({ ...w, title: w.title.trim(), filters: w.filters.filter((f) => f.values.length) });
  }
  return (
    <Modal title={was ? "Edit widget" : "New widget"} wide submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={done}>{was ? "Update widget" : "Add widget"}</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kind"><Select ariaLabel="Kind" value={w.kind} onChange={(kind) => setW(newKind(w, kind))} options={KINDS} /></Field>
          <Field label="Width"><Segmented value={String(w.wide)} onChange={(v) => set({ wide: Number(v) as Widget["wide"] })} options={[{ value: "1", label: "Quarter" }, { value: "2", label: "Half" }, { value: "3", label: "Three quarters" }, { value: "4", label: "Full" }]} /></Field>
          <Field label="Title (optional)"><Input aria-label="Title" maxLength={80} placeholder={titleOf({ ...w, title: "" }) || "A heading"} value={w.title} onChange={(x) => set({ title: x.target.value })} /></Field>
          {w.kind === "over" ? <Field label="Shows"><Select ariaLabel="Shows" value={w.flow ? "flow" : w.measure} onChange={(v: Measure | "flow") => set(v === "flow" ? { flow: true, split: null } : { flow: false, measure: v })} options={[{ value: "flow" as const, label: "Created and finished", hint: "Next to each other" }, ...MEASURES.filter((m) => m.dated)]} /></Field> : null}
          {measured && w.kind !== "over" ? <Field label="Shows"><Select ariaLabel="Shows" value={w.measure} onChange={(measure) => set({ measure })} options={MEASURES} /></Field> : null}
          {w.kind === "tasks" ? <Field label="Shows"><Select ariaLabel="Shows" value={w.which} onChange={(which) => set({ which })} options={WHICH} /></Field> : null}
          {w.kind === "table" ? <Field label="Figures"><Values label="Figures" choices={plain(MEASURES.map((m) => ({ key: m.value, label: m.label })))} picked={w.measures} onChange={(v) => { if (v.length > 5) return setError("A table can have 5 figures"); setError(""); set({ measures: v as Measure[] }); }} /></Field> : null}
          {grouped ? <Field label="By"><Select ariaLabel="By" value={w.by} onChange={(by) => set({ by })} options={dims} /></Field> : null}
          {w.kind === "over" ? <Field label="Columns"><Select ariaLabel="Columns" value={w.every} onChange={(every) => set({ every })} options={[{ value: "auto", label: "What fits the period" }, { value: "day", label: "Days" }, { value: "week", label: "Weeks" }, { value: "month", label: "Months" }]} /></Field> : null}
          {w.kind === "over" && !w.flow && w.measure !== "took" ? <Field label="Colors"><Select ariaLabel="Colors" value={w.split ?? ""} onChange={(v: Dim | "") => set({ split: v || null })} options={[{ value: "" as const, label: "One color" }, ...dims.map((x) => ({ ...x, label: `By ${x.label.toLowerCase()}` }))]} /></Field> : null}
          {rows ? <Field label="Rows at most"><Input aria-label="Rows at most" type="number" min={1} max={50} value={w.most} onChange={(x) => set({ most: Math.min(50, Math.max(1, parseInt(x.target.value, 10) || 1)) })} /></Field> : null}
        </div>
        {w.kind === "text" ? <Field label="Text"><TextArea aria-label="Text" rows={5} maxLength={2000} value={w.text} onChange={(x) => set({ text: x.target.value })} /></Field> : (
          <div className="space-y-2">
            <p className="text-[12px] text-muted">Only tasks where</p>
            {w.filters.map((f, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto] items-start gap-2 border-b border-line-light pb-2 sm:grid-cols-[150px_100px_1fr_auto]">
                <Select className="max-sm:col-span-2" ariaLabel={`Condition ${i + 1}`} value={f.field} onChange={(field) => filter(i, { field, values: [] })} options={dims} />
                <Select className="max-sm:col-span-2" ariaLabel={`Is or is not ${i + 1}`} value={f.not ? "not" : "is"} onChange={(v) => filter(i, { not: v === "not" })} options={[{ value: "is", label: "is" }, { value: "not", label: "is not" }]} />
                <Values label={`Values ${i + 1}`} choices={plain(e.choices(f.field))} picked={f.values} onChange={(values) => filter(i, { values })} />
                <IconButton label={`Remove condition ${i + 1}`} align="end" className="size-8 hover:!text-danger" onClick={() => set({ filters: w.filters.filter((_, x) => x !== i) })}><Trash size={13} /></IconButton>
              </div>
            ))}
            <Button variant="ghost" disabled={w.filters.length >= 10} onClick={() => set({ filters: [...w.filters, { field: "who", not: false, values: [] }] })}><Plus size={13} /> Add condition</Button>
          </div>
        )}
        {w.kind === "progress" ? <p className="text-[12px] text-muted">Counts open tasks, and those finished in the last two years.</p> : null}
        {w.kind === "text" ? null : <section aria-label="Preview" className="@container rounded-lg bg-canvas p-4"><h3 className="mb-3 text-[13px] font-medium wrap-anywhere">{titleOf(w)}</h3><WidgetView w={show(e, { ...w, most: Math.min(w.most, 5) }, span)} /></section>}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
/** Another kind starts at its own width and with a figure it can show. What's picked otherwise stays. */
const newKind = (w: Widget, kind: Widget["kind"]): Widget => ({ ...readWidget({ ...w, kind, wide: undefined, flow: kind === "over", measure: kind === "over" ? "done" : w.measure }), title: w.title });
