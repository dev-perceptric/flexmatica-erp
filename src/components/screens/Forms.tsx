"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { FormSheet, Ask, rowsOf } from "../forms/FormView";
import { KIND, State, stateOf, STATES, STATE_TONES, formLink, type FormKind, type Standing } from "../forms/bits";
import { answerWords, SUBMISSION, SubmissionSheet, type Submission } from "../forms/SubmissionSheet";
import { AlignLeft, CircleDashed, Copy, Eye, FileIcon, FormIcon, Hash, Inbox, LinkIcon, Mail, PagesIcon, Percent, Phone, Plus, Shapes, ShieldCheck, Target, Templates, UserIcon } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Modal } from "../Overlay";
import { allRows } from "../Records";
import { Badge, Button, Empty, ErrorNote, Field, Input, Loading, must, Page, Segmented, Soft, TabNav, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { Branded } from "../Branded";
import { NO_BRAND, readBrand, type Look } from "@/lib/brand";
import { copyForm, newField, newForm, newStep, questions, readForm, sourceWords, type Form } from "@/lib/forms/schema";
import { makeForm, setupForms } from "@/lib/forms/setup";
import { may } from "@/lib/roles";
import { TEMPLATES, type Template } from "@/lib/forms/templates";
import { todayIn } from "@/lib/quotes";
import { plainError } from "@/lib/retry";
import { copyLink } from "./quoteBits";
import { dateColumn } from "./saleColumns";
import { blank, clientColumn } from "./shared";

// Forms as three tables: the forms, what came in through them, and the templates they start from.

const TABS = [
  { value: "forms", href: "/forms", label: "Forms", icon: <FormIcon size={14} /> },
  { value: "submissions", href: "/forms/submissions", label: "Submissions", icon: <Inbox size={14} /> },
  { value: "templates", href: "/forms/templates", label: "Templates", icon: <Templates size={14} /> },
] as const;
type Tab = (typeof TABS)[number]["value"];

function Frame({ tab, actions, toolbar, children }: { tab: Tab; actions?: React.ReactNode; toolbar?: React.ReactNode; children: React.ReactNode }) {
  const router = useRouter();
  useEffect(() => { for (const t of TABS) if (t.value !== tab) router.prefetch(t.href); }, [router, tab]);
  return (
    <Page icon={<FormIcon size={14} />} title="Forms" flush actions={actions} toolbar={toolbar} tabs={<TabNav<Tab> look="line" label="Forms" value={tab} onChange={(t) => t !== tab && router.push(TABS.find((x) => x.value === t)!.href)} tabs={[...TABS]} />}>
      {children}
    </Page>
  );
}
const Named = ({ icon, name }: { icon: React.ReactNode; name: string }) => (
  <span className="flex items-center gap-2"><span className="flex shrink-0 text-faint">{icon}</span><span className="min-w-0 font-medium wrap-anywhere">{name}</span></span>
);
const number = <T,>(key: string, label: string, icon: React.ReactNode, get: (r: T) => number | null, more: Partial<Column<T>> = {}): Column<T> => ({ key, label, type: "number", icon, get, render: (r) => (get(r) === null ? blank : <span className="tabular-nums">{get(r)}</span>), ...more });
const kindColumn = <T extends { kind: FormKind }>(): Column<T> => ({ key: "kind", label: "Type", type: "select", icon: <Shapes size={13} />, options: [KIND.lead.label, KIND.client.label], tones: { [KIND.lead.label]: KIND.lead.tone, [KIND.client.label]: KIND.client.tone }, get: (r) => KIND[r.kind].label, render: (r) => <Badge tone={KIND[r.kind].tone}>{KIND[r.kind].label}</Badge> });

// The forms ----------------------------------------------------------------------------------------------------------------

type Row = Standing & { id: string; key: string; name: string; kind: FormKind; created_at: string; all: { count: number }[]; last: { created_at: string }[]; seen: number };

/** Renames, copies and deletes, the same for forms and templates. */
function useFormRows(reload: () => void) {
  const { sb, ws } = useApp();
  return {
    onRename: async (r: { id: string }, name: string) => {
      const { error } = await sb.from("forms").update({ name: name.trim().slice(0, 120) }).eq("id", r.id).select("id").single();
      if (error) throw new Error(plainError(error.message, "Couldn't rename it"));
      reload();
    },
    duplicate: async (ids: string[]) => {
      const rows = must(await sb.from("forms").select("name, kind, draft, is_template").in("id", ids)) as { name: string; kind: FormKind; draft: unknown; is_template: boolean }[];
      for (const r of rows) await makeForm(sb, ws, { ...r, name: `${r.name.slice(0, 110)} copy`, draft: copyForm(readForm(r.draft)) });
      reload();
    },
    remove: (noun: string) => (ids: string[]) =>
      deleteLater(`Deleted ${countOf(ids.length, noun)}`, ids, async () => {
        const { error } = await sb.from("forms").delete().in("id", ids).select("id");
        if (error) throw new Error(error.message);
      }, reload),
  };
}

export function FormsScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const [adding, setAdding] = useState(false);
  const today = todayIn(ws.timezone);
  const list = useLoad(
    async () => {
      if (ws.forms_ready === false && may(ws.can, "clients", true)) await setupForms(sb, ws);
      // Views are added up in the database: there can be more days than a list holds.
      const [forms, seen] = await Promise.all([
        sb.from("forms").select("id, key, name, kind, version, changed, paused, opens_on, closes_on, created_at, all:form_submissions(count), last:form_submissions(created_at)")
          .eq("workspace_id", ws.id).eq("is_template", false).is("all.spam", null).is("last.spam", null)
          .order("created_at", { referencedTable: "last", ascending: false }).limit(1, { referencedTable: "last" }).order("created_at"),
        sb.rpc("form_views", { p_ws: ws.id }),
      ]);
      const views = new Map((must(seen) as { form_id: string; n: number }[]).map((x) => [x.form_id, x.n]));
      return (must(forms) as unknown as Omit<Row, "seen">[]).map((f): Row => ({ ...f, seen: views.get(f.id) ?? 0 }));
    },
    `${ws.id}:forms`,
    `scr:${ws.id}:forms`,
  );
  const v = useViews(sb, ws.id, "form");
  const act = useFormRows(list.reload);
  const count = (f: Row) => f.all[0]?.count ?? 0;
  const views = (f: Row) => f.seen;
  const rate = (f: Row) => (views(f) ? Math.min(100, Math.round((count(f) / views(f)) * 100)) : null);
  const columns: Column<Row>[] = [
    { key: "name", label: "Form", type: "text", first: true, icon: <FormIcon size={13} />, get: (f) => f.name, render: (f) => <Named icon={<FormIcon size={14} />} name={f.name} /> },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: STATES, tones: STATE_TONES, get: (f) => stateOf(f, today).label, render: (f) => <State f={f} today={today} /> },
    kindColumn<Row>(),
    number<Row>("views", "Views", <Eye size={13} />, views),
    number<Row>("submissions", "Submissions", <Inbox size={13} />, count),
    number<Row>("rate", "Completion", <Percent size={13} />, rate, { render: (f) => (rate(f) === null ? blank : <span className="tabular-nums">{rate(f)}%</span>) }),
    { ...dateColumn<Row>("last", "Last submission", (f) => f.last[0]?.created_at ?? null), width: 180 },
    dateColumn<Row>("created", "Created", (f) => f.created_at, { hide: true }),
  ];
  const all = list.data?.filter((r) => !hidden.has(r.id)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const add = <Button onClick={() => setAdding(true)}><Plus size={14} /> New form</Button>;
  return (
    <Frame tab="forms" actions={add} toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="forms" />}>
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!all || !rows ? (list.error ? null : <Loading shape="table" />) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="forms"
          onOpen={(f) => router.push(`/forms/${f.id}`)}
          onNew={() => setAdding(true)}
          onRename={act.onRename}
          onDelete={act.remove("forms")}
          deleteNote="Submissions will be kept."
          actions={[
            { label: "Copy link", icon: <LinkIcon size={15} />, run: (ids) => { const live = all.filter((f) => ids.includes(f.id) && f.version && f.kind === "lead"); if (live.length) void copyLink(live.map((f) => formLink(f.key)).join("\n")); else notify("Only published lead forms have a link"); } },
            { label: "Duplicate", icon: <Copy size={15} />, run: act.duplicate },
          ]}
        />
      )}
      {adding ? <NewForm onClose={() => setAdding(false)} /> : null}
    </Frame>
  );
}

const BLANK: Record<FormKind, () => Form> = {
  lead: () => newForm({ title: "Contact", steps: [newStep([newField("text", { label: "Full name", required: true, save: "name" }), newField("email", { label: "Work email", required: true, save: "email" }), newField("textarea", { label: "Message" })])] }),
  client: () => newForm({ title: "Client form", steps: [newStep([newField("textarea", { label: "Details", required: true })])] }),
};
type Saved = { id: string; name: string; kind: FormKind; draft: unknown };

/** A new form, from a template or with the least a form needs. */
function NewForm({ onClose }: { onClose: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [kind, setKind] = useState<FormKind>("lead");
  const [from, setFrom] = useState("blank");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saved = useLoad(async () => must(await sb.from("forms").select("id, name, kind, draft").eq("workspace_id", ws.id).eq("is_template", true).order("created_at")) as Saved[], `${ws.id}:form-templates:pick`);
  const choices = [
    { id: "blank", name: "Blank form", about: kind === "lead" ? "Name, email and message" : "One question to start from", icon: <Plus size={16} />, form: BLANK[kind] },
    ...(saved.data ?? []).filter((t) => t.kind === kind).map((t) => ({ id: t.id, name: t.name, about: "Saved template", icon: <Templates size={16} />, form: () => copyForm(readForm(t.draft)) })),
    ...TEMPLATES.filter((t) => t.kind === kind).map((t) => ({ id: t.id, name: t.name, about: t.about, icon: <FormIcon size={16} />, form: t.form })),
  ];
  const pick = choices.find((c) => c.id === from) ?? choices[0]!;
  async function make() {
    if (busy) return;
    setBusy(true);
    try {
      router.push(`/forms/${await makeForm(sb, ws, { name: name.trim() || (pick.id === "blank" ? "Untitled form" : pick.name), kind, draft: pick.form() })}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title="New form" onClose={onClose} submit footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void make()}><Plus size={14} /> Create form</Button></>}>
      <Segmented<FormKind> value={kind} onChange={(k) => { setKind(k); setFrom("blank"); }} options={[{ value: "lead", label: "Lead form", icon: <Target size={14} /> }, { value: "client", label: "Client form", icon: <UserIcon size={14} /> }]} />
      <Field icon={<FormIcon />} label="Name"><Input aria-label="Name" autoFocus maxLength={120} placeholder={pick.id === "blank" ? "Untitled form" : pick.name} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div role="radiogroup" aria-label="Template" className="-mx-1 max-h-[44vh] space-y-0.5 overflow-y-auto px-1 py-0.5">
        {choices.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={c.id === pick.id} onClick={() => setFrom(c.id)} className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-[background-color,box-shadow] duration-[var(--duration-fast)] ${c.id === pick.id ? "bg-hover shadow-[inset_0_0_0_1.5px_var(--accent-9)]" : "hover:bg-hover"}`}>
            <span className="flex shrink-0 text-muted">{c.icon}</span>
            <span className="min-w-0"><span className="block text-[13px] font-medium wrap-anywhere">{c.name}</span><span className="block text-[12px] wrap-anywhere text-muted">{c.about}</span></span>
          </button>
        ))}
      </div>
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}

// Submissions ----------------------------------------------------------------------------------------------------------------

/** What came in, for every form, or for one with a column per question. */
export function useSubmissions(form?: { id: string; kind: FormKind; draft: Form }) {
  const { sb, ws } = useApp();
  const hidden = useHidden();
  const params = useSearchParams();
  const [open, setOpen] = useState<string | null>(() => params.get("open"));
  // The email about held submissions opens them at once.
  const [spam, setSpam] = useState(params.get("view") === "spam");
  const list = useLoad(
    () => allRows<Submission>((a, b) => {
      const q = sb.from("form_submissions").select(SUBMISSION).eq("workspace_id", ws.id);
      return (form ? q.eq("form_id", form.id) : q).order("created_at", { ascending: false }).range(a, b) as never;
    }),
    `${ws.id}:submissions:${form?.id ?? "all"}`,
    `scr:${ws.id}:submissions:${form?.id ?? "all"}`,
  );
  const v = useViews(sb, ws.id, "form_submission");
  const words = (key: string, label: string, icon: React.ReactNode, get: (s: Submission) => string | null, more: Partial<Column<Submission>> = {}): Column<Submission> => ({ key, label, type: "text", icon, get, render: (s) => (get(s) ? <span className="line-clamp-3 wrap-anywhere" title={get(s)!}>{get(s)}</span> : blank), ...more });
  const sender = (s: Submission) => s.name ?? s.email ?? s.companies?.name ?? "Unknown sender";
  const columns: Column<Submission>[] = [
    { key: "sender", label: "Sender", type: "text", first: true, icon: <UserIcon size={13} />, get: sender, render: (s) => <Named icon={<Inbox size={14} />} name={sender(s)} /> },
    ...(form ? [] : [words("form", "Form", <FormIcon size={13} />, (s) => s.form_name), kindColumn<Submission>()]),
    clientColumn<Submission>(),
    words("email", "Email address", <Mail size={13} />, (s) => s.email, { width: 250, render: (s) => (s.email ? <span className="wrap-anywhere"><Soft text={s.email} /></span> : blank) }),
    ...(form
      ? questions(form.draft).filter((q) => q.type !== "email" && q.save !== "name").map((q) => words(`q:${q.id}`, q.label || "Untitled question", <AlignLeft size={13} />, (s) => { const k = s.answers.find((x) => x.id === q.id); return k ? answerWords(k) : null; }, { long: true, width: 180 }))
      : [words("phone", "Phone number", <Phone size={13} />, (s) => s.phone, { hide: true })]),
    ...(form?.kind === "client" ? [] : [words("source", "Source", <Target size={13} />, (s) => (s.kind === "lead" ? sourceWords(s.source) : null))]),
    dateColumn<Submission>("created", "Received", (s) => s.created_at),
  ];
  const kept = list.data?.filter((r) => !hidden.has(r.id)) ?? null;
  const held = kept?.filter((s) => s.spam).length ?? 0;
  const all = kept?.filter((s) => Boolean(s.spam) === (spam && held > 0)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const nothing = kept?.length === 0;
  const remove = (ids: string[]) =>
    deleteLater(`Deleted ${countOf(ids.length, "submissions")}`, ids, async () => {
      const { error } = await sb.from("form_submissions").delete().in("id", ids).select("id");
      if (error) throw new Error(error.message);
    }, list.reload);
  const unspam = async (ids: string[]) => {
    for (const id of ids) { const { error } = await sb.rpc("form_unspam", { p_id: id }); if (error) throw new Error(plainError(error.message, "Couldn't move it")); }
    list.reload();
  };
  return {
    kept,
    nothing,
    bar: nothing ? undefined : (
      <>
        {held ? <Segmented value={spam ? "spam" : "in"} onChange={(x) => setSpam(x === "spam")} options={[{ value: "in", label: "Submissions" }, { value: "spam", label: "Spam", count: held }]} /> : null}
        <ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="submissions" />
      </>
    ),
    body: (empty: React.ReactNode) => (
      <>
        {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
        {nothing ? empty : !all || !rows ? (list.error ? null : <Loading shape="table" />) : <ListTable columns={columns} base={all} rows={rows} v={v} noun="submissions" onOpen={(s) => setOpen(s.id)} openId={open ?? undefined} onDelete={remove} actions={spam && held ? [{ label: "Not spam", icon: <ShieldCheck size={15} />, run: unspam }] : undefined} />}
        {open ? <SubmissionSheet key={open} id={open} onClose={() => setOpen(null)} onChange={list.reload} /> : null}
      </>
    ),
  };
}

export function SubmissionsScreen() {
  const router = useRouter();
  const s = useSubmissions();
  return (
    <Frame tab="submissions" toolbar={s.bar}>
      {s.body(<Empty figure="dish" title="No submissions yet" action={<Button onClick={() => router.push("/forms")}><FormIcon size={14} /> All forms</Button>} />)}
    </Frame>
  );
}

// Templates --------------------------------------------------------------------------------------------------------------------

type Kit = { id: string; name: string; kind: FormKind; form: Form; built: Template | null; created_at: string | null };

export function FormTemplates() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const hidden = useHidden();
  const [look, setLook] = useState<Kit | null>(null);
  const list = useLoad(async () => must(await sb.from("forms").select("id, name, kind, draft, created_at").eq("workspace_id", ws.id).eq("is_template", true).order("created_at")) as (Saved & { created_at: string })[], `${ws.id}:form-templates`, `scr:${ws.id}:form-templates`);
  const v = useViews(sb, ws.id, "form_template");
  const act = useFormRows(list.reload);
  const all: Kit[] | null = list.data && [
    ...list.data.filter((t) => !hidden.has(t.id)).map((t) => ({ id: t.id, name: t.name, kind: t.kind, form: readForm(t.draft), built: null, created_at: t.created_at })),
    ...TEMPLATES.map((t) => ({ id: t.id, name: t.name, kind: t.kind, form: t.form(), built: t, created_at: null })),
  ];
  const mine = (ids: string[]) => ids.filter((id) => !TEMPLATES.some((t) => t.id === id));
  async function add(row: { name: string; kind: FormKind; draft: Form; is_template?: boolean }) {
    try {
      router.push(`/forms/${await makeForm(sb, ws, row)}`);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  const blankOne = () => void add({ name: "Untitled template", kind: "lead", draft: BLANK.lead(), is_template: true });
  const columns: Column<Kit>[] = [
    { key: "name", label: "Template", type: "text", first: true, icon: <Templates size={13} />, get: (t) => t.name, render: (t) => <Named icon={<Templates size={14} />} name={t.name} /> },
    kindColumn<Kit>(),
    { key: "about", label: "Contents", type: "text", icon: <AlignLeft size={13} />, width: 260, get: (t) => t.built?.about ?? null, render: (t) => (t.built ? <span className="wrap-anywhere text-muted">{t.built.about}</span> : blank) },
    number<Kit>("questions", "Questions", <Hash size={13} />, (t) => questions(t.form).length),
    number<Kit>("pages", "Pages", <PagesIcon size={13} />, (t) => t.form.steps.length),
    { key: "origin", label: "Origin", type: "select", icon: <FileIcon size={13} />, options: ["Built-in", "Custom"], tones: { "Built-in": "gray", Custom: "brand" }, get: (t) => (t.built ? "Built-in" : "Custom"), render: (t) => <Badge tone={t.built ? "gray" : "brand"}>{t.built ? "Built-in" : "Custom"}</Badge> },
  ];
  const rows = all ? applyView(all, columns, v.config) : null;
  return (
    <Frame tab="templates" actions={<Button onClick={blankOne}><Plus size={14} /> New template</Button>} toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="templates" />}>
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!all || !rows ? (list.error ? null : <Loading shape="table" />) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="templates"
          onOpen={(t) => (t.built ? setLook(t) : router.push(`/forms/${t.id}`))}
          onNew={blankOne}
          onRename={async (t, name) => { if (t.built) throw new Error("Built-in templates can't be renamed"); await act.onRename(t, name); }}
          onDelete={(ids) => { const own = mine(ids); if (own.length) act.remove("templates")(own); else notify("Built-in templates can't be deleted"); }}
          deleteNote="Forms made from it are not affected."
        />
      )}
      {look ? <TemplateLook kit={look} onClose={() => setLook(null)} onUse={() => void add({ name: look.name, kind: look.kind, draft: copyForm(look.form) })} /> : null}
    </Frame>
  );
}

/** The agency's own brand, for drawing a form as its clients see it. */
export function useOwnLook() {
  const { sb, ws } = useApp();
  return useLoad(async () => {
    const { data, error } = await sb.from("workspaces").select("logo, brand").eq("id", ws.id).single();
    if (error) throw new Error(error.message);
    return { logo: data.logo as string | null, look: (Object.keys((data.brand ?? {}) as object).length ? readBrand(data.brand) : NO_BRAND) as Look };
  }, `${ws.id}:own-look`, `scr:${ws.id}:own-look`);
}

function TemplateLook({ kit, onClose, onUse }: { kit: Kit; onClose: () => void; onUse: () => void }) {
  const { ws } = useApp();
  const own = useOwnLook();
  const style = kit.form.style ?? own.data?.look.style ?? "modern";
  return (
    <Modal wide title={kit.name} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button onClick={onUse}><Plus size={14} /> Use template</Button></>}>
      {!own.data ? <Loading /> : (
        <div tabIndex={0} role="region" aria-label="Preview" className="max-h-[62vh] overflow-y-auto"><div inert>
          <Branded look={{ ...own.data.look, style }}>
            <FormSheet style={style} agency={ws.name} logo={own.data.logo}>
              <h2 className="f-title">{kit.form.title}</h2>
              {kit.form.intro ? <p className="f-intro">{kit.form.intro}</p> : null}
              {kit.form.steps.map((s) => (
                <div key={s.id} className="mt-7">
                  {s.title ? <h3 className="f-step mb-5">{s.title}</h3> : null}
                  <div className="f-fields">{rowsOf(s.fields).map((row) => <div key={row[0]!.id} className="f-row" data-two={row.length > 1 || undefined}>{row.map((f) => <Ask key={f.id} f={f} value={undefined} onChange={() => {}} />)}</div>)}</div>
                </div>
              ))}
              <span className="f-go mt-7">{kit.form.button}</span>
            </FormSheet>
          </Branded>
        </div></div>
      )}
    </Modal>
  );
}
