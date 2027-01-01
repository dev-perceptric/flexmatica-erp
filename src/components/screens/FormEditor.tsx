"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Branded } from "../Branded";
import { askConfirm } from "../Dialogs";
import { Build, type MeetingType, type Picked } from "../forms/Build";
import { formLink, KIND, stateOf, type FormKind } from "../forms/bits";
import { FormSettings, type Options } from "../forms/FormSettings";
import { Logic } from "../forms/Logic";
import { ShareClient, ShareLead } from "../forms/Share";
import { ChevronRight, CircleAlert, Copy, Eye, FormIcon, Inbox, LinkIcon, MoreHorizontal, Pencil, Plus, Redo, Rocket, RouteIcon, Send, Sliders, Templates, Trash, Undo } from "../Icons";
import { Modal } from "../Overlay";
import { Menu } from "../RecordBits";
import { Badge, Button, Empty, ErrorNote, IconButton, Loading, must, Page, TabNav, useAddressTab, useApp, useLoad } from "../ui";
import { deleteLater, notify } from "../Undo";
import { SAVE_WORDS, useAutosave } from "@/lib/autosave";
import { copyForm, problems, questions, readForm, walk, type Form, type Problem } from "@/lib/forms/schema";
import { makeForm } from "@/lib/forms/setup";
import { todayIn } from "@/lib/quotes";
import { plainError, withRetry } from "@/lib/retry";
import { useOwnLook, useSubmissions } from "./Forms";
import { TestForm } from "./PublicForm";
import { copyLink } from "./quoteBits";

type Row = Options & { id: string; key: string; name: string; kind: FormKind; draft: unknown; live: unknown; version: number; rev: number; is_template: boolean; auto_send: boolean };
const FORM = "id, key, name, kind, draft, live, version, rev, is_template, paused, opens_on, closes_on, most, notify, thanks, deal, owner_id, auto_send, project_id";
const TABS = ["build", "logic", "share", "submissions", "settings"] as const;
type Tab = (typeof TABS)[number];

export function FormEditor({ id, asked }: { id: string; asked?: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const own = useOwnLook();
  const rec = useLoad(async () => {
    const types = () => sb.from("meeting_types").select("id, name, minutes, slug").eq("workspace_id", ws.id).eq("active", true).order("created_at");
    const [f, had] = await Promise.all([sb.from("forms").select(FORM).eq("id", id).eq("workspace_id", ws.id).maybeSingle(), types()]);
    let m = had;
    // Bookings after a form need a meeting type, so the first one is made here if Meetings was never opened.
    if (!m.error && !m.data.length && !(await sb.rpc("meetings_setup", { p_ws: ws.id })).error) m = await types();
    if (f.error) throw new Error(f.error.message);
    return { row: f.data as Row | null, meetings: must(m) as (MeetingType & { slug: string })[] };
  }, `form:${id}`);
  const back = { label: "Forms", onClick: () => router.push("/forms") };
  if (!rec.data?.row || !own.data)
    return (
      <Page icon={<FormIcon size={14} />} title={rec.data && !rec.data.row ? "Form not found" : ""} back={back}>
        {rec.error || own.error ? <ErrorNote message={rec.error || own.error} /> : rec.data && !rec.data.row ? <Empty figure="query" title="Form not found" action={<Button onClick={back.onClick}>All forms</Button>} /> : <Loading shape="record" />}
      </Page>
    );
  return <Editor key={id} row={rec.data.row} meetings={rec.data.meetings} own={own.data} asked={asked} />;
}

type Steps = { past: Form[]; now: Form; next: Form[] };
/** The form with its way back. Typing in one box is one step. */
function useHistory(first: Form, save: (f: Form) => void) {
  const [h, setH] = useState<Steps>({ past: [], now: first, next: [] });
  const last = useRef({ tag: "", at: 0 });
  const go = (to: Steps) => { setH(to); save(to.now); };
  return {
    form: h.now,
    change: (now: Form, tag = "") => {
      if (now === h.now) return;
      const same = tag && last.current.tag === tag && Date.now() - last.current.at < 2000;
      last.current = { tag, at: Date.now() };
      go({ past: same ? h.past : [...h.past.slice(-99), h.now], now, next: [] });
    },
    undo: h.past.length ? () => { last.current.tag = ""; go({ past: h.past.slice(0, -1), now: h.past.at(-1)!, next: [h.now, ...h.next] }); } : null,
    redo: h.next.length ? () => { last.current.tag = ""; go({ past: [...h.past, h.now], now: h.next[0]!, next: h.next.slice(1) }); } : null,
  };
}

function Editor({ row, meetings, own, asked }: { row: Row; meetings: (MeetingType & { slug: string })[]; own: { logo: string | null; look: Parameters<typeof Build>[0]["look"] }; asked?: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [tab, setTab] = useAddressTab<Tab>(`/forms/${row.id}`, TABS, "build", asked);
  const [f, setF] = useState(row);
  const [live, setLive] = useState<string | null>(() => (row.live ? JSON.stringify(readForm(row.live)) : null));
  const [picked, pick] = useState<Picked>(null);
  const [page, setPage] = useState("");
  const [preview, setPreview] = useState(false);
  const [missing, setMissing] = useState<Problem[] | null>(null);
  const [busy, setBusy] = useState(false);
  // The draft is saved over the one it came from and no other. What someone else saved meanwhile waits here for a choice.
  const rev = useRef(row.rev);
  const [theirs, setTheirs] = useState<{ draft: unknown; rev: number } | null>(null);
  const clash = useRef(false);
  const look = async () => must(await sb.from("forms").select("draft, rev").eq("id", row.id).maybeSingle()) as { draft: unknown; rev: number } | null;
  const ask = (now: { draft: unknown; rev: number }) => { clash.current = true; setTheirs(now); };
  const save = useAutosave<Partial<Row>>(async ({ draft, ...part }) => {
    const put = (row_: object) => withRetry(async () => { const q = sb.from("forms").update(row_).eq("id", row.id); return await (draft !== undefined && "draft" in row_ ? q.eq("rev", rev.current) : q).select("rev"); });
    const failed = (message?: string) => { notify(message ? plainError(message, "Couldn't save the form") : "Form deleted by a team member"); return false; };
    if (Object.keys(part).length) {
      const { data, error } = await put(part);
      if (error || !data?.length) return failed(error?.message);
    }
    if (draft === undefined) return true;
    if (clash.current) return false;
    const { data, error } = await put({ draft });
    if (error) return failed(error.message);
    if (data?.length) { rev.current = (data[0] as { rev: number }).rev; return true; }
    try {
      const now = await look();
      if (!now) return failed();
      // Ours arrived and only the answer got lost.
      if (JSON.stringify(readForm(now.draft)) === JSON.stringify(readForm(draft))) { rev.current = now.rev; return true; }
      ask(now);
      return false;
    } catch (e) {
      return failed((e as Error).message);
    }
  });
  const { form, change, undo, redo } = useHistory(readForm(row.draft), (draft) => save.push({ draft }));
  const set = (part: Partial<Row>) => { setF((now) => ({ ...now, ...part })); save.push(part); };
  async function settle(mine: boolean) {
    if (!theirs) return;
    rev.current = theirs.rev;
    clash.current = false;
    setTheirs(null);
    // Both ways are one step for Undo, so the other version isn't gone.
    if (!mine) change(readForm(theirs.draft));
    else save.push({ draft: form });
    await save.flush();
  }
  const changed = useMemo(() => JSON.stringify(form) !== live, [form, live]);
  const state = stateOf({ ...f, version: live === null ? 0 : 1, changed }, todayIn(ws.timezone));
  const template = f.is_template;

  const keys = useRef({ undo, redo });
  useEffect(() => { keys.current = { undo, redo }; });
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      // A text box undoes its own typing.
      if ((e.target as HTMLElement).closest?.("input, textarea, [role=dialog]")) return;
      const go = e.shiftKey ? keys.current.redo : keys.current.undo;
      if (go) { e.preventDefault(); go(); }
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, []);

  const calendarOff = form.after.kind === "meeting" && Boolean(form.after.meeting) && !meetings.some((m) => m.id === form.after.meeting);
  const openField = (id: string) => { setTab("build"); const s = form.steps.find((x) => x.fields.some((y) => y.id === id)); if (s) setPage(s.id); pick(id); };
  async function publish(anyway = false) {
    if (busy) return;
    const bad = [...problems(form, f.kind), ...(calendarOff ? [{ text: "The meeting type of the thank-you page is off or deleted", step: "after" }] : [])];
    if (bad.some((p) => !p.soft) || (bad.length && !anyway)) return setMissing(bad);
    setMissing(null);
    setBusy(true);
    const sent = (await save.flush()) ? await withRetry(() => sb.rpc("form_publish", { p_id: row.id, p_rev: rev.current })) : null;
    if (sent?.error) {
      const now = /Someone else changed/.test(sent.error.message) ? await look().catch(() => null) : null;
      if (now) ask(now);
      else notify(plainError(sent.error.message, "Couldn't publish the form"));
    } else if (sent) {
      const first = live === null;
      setLive(JSON.stringify(form));
      notify("Published", f.kind === "lead" ? { label: "Copy link", run: () => void copyLink(formLink(f.key)) } : undefined);
      if (first) setTab("share");
    }
    setBusy(false);
  }
  async function copy(as: { name: string; is_template?: boolean }, open: boolean) {
    try {
      const id = await makeForm(sb, ws, { kind: f.kind, draft: copyForm(form), ...as });
      if (open) router.push(`/forms/${id}`);
      else notify("Saved to templates", { label: "Open", run: () => router.push(`/forms/${id}`) });
    } catch (e) {
      notify((e as Error).message);
    }
  }
  async function remove() {
    if (!(await askConfirm(`Delete “${f.name}”?`, { body: template ? "Forms made from it are not affected." : "Its link will stop working. Submissions will be kept.", ok: "Delete", danger: true }))) return;
    save.drop();
    router.push(template ? "/forms/templates" : "/forms");
    deleteLater(`Deleted ${f.name}`, [row.id], async () => {
      const { error } = await sb.from("forms").delete().eq("id", row.id).select("id");
      if (error) throw new Error(error.message);
    });
  }
  const style = form.style ?? own.look.style;
  const subs = useSubmissions({ id: row.id, kind: f.kind, draft: form });
  const count = subs.kept?.filter((s) => !s.spam).length;
  const goLive = <Button busy={busy} onClick={() => void publish()}><Rocket size={14} /> Publish</Button>;
  const first = live === null;
  return (
    <Page
      icon={template ? <Templates size={14} /> : <FormIcon size={14} />}
      title={f.name}
      back={template ? { label: "Form templates", onClick: () => router.push("/forms/templates") } : { label: "Forms", onClick: () => router.push("/forms") }}
      flush
      onRename={(n) => set({ name: n.slice(0, 120) })}
      badge={<>{template ? null : <Badge tone={state.tone}>{state.label}</Badge>}<Badge tone={KIND[f.kind].tone}>{KIND[f.kind].label}</Badge></>}
      tabs={
        <TabNav<Tab>
          look="line"
          label="Form"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "build", label: "Build", icon: <Pencil /> },
            { value: "logic", label: "Logic", icon: <RouteIcon /> },
            ...(template ? [] : ([{ value: "share", label: "Share", icon: <Send /> }, { value: "submissions", label: "Submissions", icon: <Inbox />, count: count || undefined }, { value: "settings", label: "Settings", icon: <Sliders /> }] as const)),
          ]}
        />
      }
      toolbar={tab === "submissions" ? subs.bar : undefined}
      actions={
        <>
          <span role="status" className="text-[12px] text-faint">{SAVE_WORDS[save.state]}</span>
          <span className="flex">
            <IconButton label="Undo" disabled={!undo} onClick={() => undo?.()}><Undo size={15} /></IconButton>
            <IconButton label="Redo" disabled={!redo} onClick={() => redo?.()}><Redo size={15} /></IconButton>
            <IconButton label="Preview" onClick={() => setPreview(true)}><Eye size={15} /></IconButton>
          </span>
          <Menu label="More actions" icon={<MoreHorizontal size={16} />} items={[
            { label: "Duplicate", icon: <Copy size={14} />, onClick: () => void copy({ name: `${f.name.slice(0, 110)} copy`, is_template: template }, true) },
            ...(template ? [] : [{ label: "Save as template", icon: <Templates size={14} />, onClick: () => void copy({ name: f.name, is_template: true }, false) }]),
            { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() },
          ]} />
          {template ? <Button onClick={() => void copy({ name: f.name }, true)}><Plus size={14} /> Use template</Button> : changed || first ? goLive : f.kind === "lead" ? <Button onClick={() => void copyLink(formLink(f.key))}><LinkIcon size={14} /> Copy link</Button> : null}
        </>
      }
    >
      {theirs ? (
        <div role="alert" className="border-b border-line bg-warning-soft px-(--gutter) py-3">
          <p>Someone else changed this form while you had it open. Nothing more is saved until you choose which version stays.</p>
          <div className="mt-2 flex flex-wrap gap-2"><Button onClick={() => void settle(true)}>Keep mine</Button><Button variant="ghost" onClick={() => void settle(false)}>Use theirs</Button></div>
        </div>
      ) : calendarOff && !template ? (
        <p role="status" className="border-b border-line bg-warning-soft px-(--gutter) py-3">The meeting type of the thank-you page is off or deleted, so visitors see no calendar. <button type="button" className="underline underline-offset-2" onClick={() => { setTab("build"); pick("after"); }}>Choose another</button></p>
      ) : null}
      {tab === "build" ? <Build form={form} change={change} picked={picked} pick={pick} page={page} setPage={setPage} kind={f.kind} look={own.look} logo={own.logo} agency={ws.name} meetings={meetings} /> : null}
      {tab === "logic" ? <Logic form={form} change={change} open={openField} /> : null}
      {template ? null : tab === "share" ? (
        first ? <Empty figure="plug" title="Not published yet" action={goLive} /> : f.kind === "lead" ? <ShareLead form={f} onKey={(key) => setF({ ...f, key })} /> : <ShareClient form={f} live onAuto={(auto_send) => set({ auto_send })} />
      ) : tab === "submissions" ? (
        <>
          {subs.nothing === false ? <Funnel id={row.id} form={live ? readForm(JSON.parse(live)) : form} submitted={count ?? 0} /> : null}
          {subs.body(<Empty figure="dish" title="No submissions yet" action={f.kind === "lead" && !first ? <Button onClick={() => void copyLink(formLink(f.key))}><LinkIcon size={14} /> Copy link</Button> : <Button onClick={() => setTab("share")}><Send size={14} /> Share</Button>} />)}
        </>
      ) : tab === "settings" ? <FormSettings kind={f.kind} o={f} set={set} /> : null}

      {preview ? (
        <Modal wide title="Preview" onClose={() => setPreview(false)}>
          <div className="-mx-2 max-h-[70vh] overflow-y-auto p-2">
            <Branded look={{ ...own.look, style }}><TestForm form={form} style={style} agency={ws.name} logo={own.logo} meeting={meetings.find((m) => m.id === form.after.meeting)?.slug ?? null} /></Branded>
          </div>
        </Modal>
      ) : null}
      {missing ? (
        <Modal title={missing.some((p) => !p.soft) ? "Required before publishing" : "Before publishing"} onClose={() => setMissing(null)} footer={missing.some((p) => !p.soft) ? undefined : <Button busy={busy} onClick={() => void publish(true)}><Rocket size={14} /> Publish anyway</Button>}>
          <ul className="-mx-2">
            {missing.map((p, i) => (
              <li key={i}>
                <button type="button" className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-[13px] hover:bg-hover" onClick={() => { setMissing(null); setTab("build"); if (p.step) setPage(p.step); pick(p.field ?? (p.step === "after" ? "after" : null)); }}>
                  <CircleAlert size={15} className="mt-0.5 text-warning" /> <span className="min-w-0 flex-1 wrap-anywhere">{p.text}</span> <ChevronRight size={14} className="mt-0.5 text-faint" />
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      ) : null}
    </Page>
  );
}

/** How far visitors get: seen, each page, sent. */
function Funnel({ id, form, submitted }: { id: string; form: Form; submitted: number }) {
  const { sb, ws } = useApp();
  const seen = useLoad(async () => must(await sb.rpc("form_views", { p_ws: ws.id, p_form: id })) as { step: string; n: number }[], `funnel:${id}`);
  if (!seen.data) return null;
  const sum = (step: string) => seen.data!.filter((x) => x.step === step).reduce((n, x) => n + x.n, 0);
  const views = Math.max(sum("view"), submitted);
  if (!views) return null;
  const always = walk(form, {}).path;
  const rows = [{ label: "Views", n: views }, ...(form.steps.length > 1 ? form.steps.map((s, i) => ({ label: s.title || `Page ${i + 1}`, n: Math.min(views, sum(s.id)) })).filter((_, i) => i > 0 && (always.includes(i) || questions({ steps: [form.steps[i]!] }).length)) : []), { label: "Submissions", n: submitted }];
  return (
    <section aria-label="Conversion" className="flex flex-wrap gap-x-8 gap-y-4 border-b border-line px-(--gutter) py-4">
      {rows.map((r) => (
        <div key={r.label} className="min-w-28 flex-1">
          <p className="text-[12px] wrap-anywhere text-muted">{r.label}</p>
          <p className="mt-0.5 flex items-baseline gap-2"><span className="text-[18px] font-semibold tabular-nums">{r.n.toLocaleString("en-US")}</span><span className="text-[12px] text-faint tabular-nums">{Math.round((r.n / views) * 100)}%</span></p>
          <span aria-hidden className="mt-2 block h-1 overflow-hidden rounded-round bg-hover"><span className="block h-full origin-left rounded-round bg-signal" style={{ transform: `scaleX(${r.n / views})` }} /></span>
        </div>
      ))}
    </section>
  );
}
