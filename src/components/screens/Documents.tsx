"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Copy, FileIcon, Hash, Plus, Presentation, ScrollText, Shapes, Star, Templates, Upload, User } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, type RecordName } from "../Records";
import { Badge, Button, Empty, ErrorNote, Loading, must, Page, TabNav, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import { readBrand } from "@/lib/brand";
import type { Contract } from "@/lib/contracts/place";
import { uploadContract } from "@/lib/contracts/upload";
import { copySlides, planName, starter, type Slide } from "@/lib/proposal";
import { todayIn } from "@/lib/quotes";
import { plainError } from "@/lib/retry";
import { readProfile } from "@/lib/setup";
import { attempt, NewQuote } from "./quoteBits";
import { dateColumn, moneyColumn, statusColumn, type Sale } from "./saleColumns";
import { blank, clientColumn } from "./shared";

// Proposals and Contracts: a table of the ones clients have, and a table of the templates they start from.

export type Kind = "proposals" | "contracts";
type Tab = "clients" | "templates";
export const CONTRACT = "id, name, body, file_id, pages, fields, is_default";

const WORDS = {
  proposals: { title: "Proposals", one: "proposal", icon: <Presentation size={14} />, part: "proposal", signed: "Accepted", empty: "No proposals yet", figure: "format" },
  contracts: { title: "Contracts", one: "contract", icon: <ScrollText size={14} />, part: "contract", signed: "Signed", empty: "No contracts yet", figure: "padlock" },
} as const;

function Tabs({ kind, tab }: { kind: Kind; tab: Tab }) {
  const router = useRouter();
  const other = tab === "clients" ? `/${kind}/templates` : `/${kind}`;
  useEffect(() => router.prefetch(other), [router, other]);
  return (
    <TabNav
      look="line"
      label={WORDS[kind].title}
      value={tab}
      onChange={(t) => t !== tab && router.push(other)}
      tabs={[
        { value: "clients", label: WORDS[kind].title, icon: WORDS[kind].icon },
        { value: "templates", label: "Templates", icon: <Templates size={14} /> },
      ]}
    />
  );
}

/** A table under the page's tabs, or its empty screen. */
function Table<T extends { id: string }>({ kind, tab, noun, list, columns, v, actions, empty, onOpen, ...rest }: {
  kind: Kind;
  tab: Tab;
  noun: string;
  list: { data: T[] | null; error: string };
  columns: Column<T>[];
  v: ReturnType<typeof useViews>;
  actions: React.ReactNode;
  empty: string;
  onOpen: (row: T) => void;
} & Pick<Parameters<typeof ListTable<T>>[0], "onNew" | "onRename" | "onDelete" | "deleteNote"> & { rowActions?: Parameters<typeof ListTable<T>>[0]["actions"] }) {
  const { rowActions, ...table } = rest;
  const hidden = useHidden();
  const all = list.data?.filter((r) => !hidden.has(r.id)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const none = all?.length === 0;
  const w = WORDS[kind];
  return (
    <Page icon={w.icon} title={w.title} flush tabs={<Tabs kind={kind} tab={tab} />} actions={none ? null : actions} toolbar={none ? undefined : <ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun={noun} />}>
      {list.error ? (
        <div className="p-4">
          <ErrorNote message={list.error} />
        </div>
      ) : null}
      {none ? <Empty figure={w.figure} title={empty} action={actions} /> : !all || !rows ? list.error ? null : <Loading shape="table" /> : <ListTable columns={columns} base={all} rows={rows} v={v} noun={noun} onOpen={onOpen} actions={rowActions} {...table} />}
    </Page>
  );
}

const Named = ({ icon, name }: { icon: React.ReactNode; name: string }) => (
  <span className="flex items-center gap-2">
    <span className="flex shrink-0 text-faint">{icon}</span>
    <span className={`min-w-0 wrap-anywhere ${name ? "font-medium" : "text-faint"}`}>{name || "Untitled"}</span>
  </span>
);

// The clients' own -----------------------------------------------------------------------------------------------------------

type Row = Sale & { number: number; title: string; created_at: string; sent_at: string | null; viewed_at: string | null; signed_at: string | null; signed_by: string | null; sent_name: string | null; companies: RecordName | null; contacts: { name: string } | null; contracts: { name: string } | null };

export function DocumentsScreen({ kind }: { kind: Kind }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const list = useLoad(
    () =>
      allRows<Row>((a, b) => {
        const q = sb.from("quotes").select("id, number, title, status, lines, tax_bp, expires_on, currency, created_at, sent_at, viewed_at, signed_at, paid_at, signed_by:signature->>name, sent_name:contract->>name, companies(id, name), contacts(name), contracts(name)").eq("workspace_id", ws.id);
        return (kind === "proposals" ? q.neq("proposal", "[]") : q.or("contract_id.not.is.null,contract.not.is.null")).order("number", { ascending: false }).range(a, b) as never;
      }),
    `${ws.id}:sales:${kind}`,
    `scr:${ws.id}:sales:${kind}`,
  );
  const v = useViews(sb, ws.id, kind === "proposals" ? "proposal" : "contract");
  const w = WORDS[kind];
  const name = (q: Row) => (kind === "proposals" ? q.title : (q.sent_name ?? q.contracts?.name ?? "Service agreement"));
  const signer = (q: Row) => q.signed_by ?? q.contacts?.name ?? null;
  const columns: Column<Row>[] = [
    { key: "name", label: kind === "proposals" ? "Proposal" : "Contract", type: "text", first: true, icon: w.icon, get: name, render: (q) => <Named icon={w.icon} name={name(q)} /> },
    clientColumn<Row>(),
    statusColumn<Row>(todayIn(ws.timezone), w.signed),
    { key: "signer", label: "Signatory", type: "text", icon: <User size={13} />, get: signer, render: (q) => (signer(q) ? <span className="wrap-anywhere">{signer(q)}</span> : blank) },
    moneyColumn<Row>("month", "Monthly", ws.currency),
    moneyColumn<Row>("once", "One-time", ws.currency, { hide: kind === "contracts" }),
    dateColumn<Row>("sent", "Sent", (q) => q.sent_at),
    dateColumn<Row>("viewed", "Viewed", (q) => q.viewed_at, { hide: kind === "contracts" }),
    dateColumn<Row>("signed", w.signed, (q) => q.signed_at),
    dateColumn<Row>("expires", "Expiry", (q) => q.expires_on, { hide: true }),
    { key: "number", label: "Quote", type: "number", icon: <Hash size={13} />, get: (q) => q.number, render: (q) => <span className="text-muted tabular-nums">{q.number}</span> },
    dateColumn<Row>("created", "Created", (q) => q.created_at, { hide: true }),
  ];
  const open = (id: string) => router.push(`/quotes/${id}?part=${w.part}`);
  return (
    <>
      <Table kind={kind} tab="clients" noun={kind} list={list} columns={columns} v={v} empty={w.empty} onOpen={(q) => open(q.id)} onNew={() => setAdding(true)} actions={<Button onClick={() => setAdding(true)}><Plus size={14} /> New {w.one}</Button>} />
      {adding ? <NewQuote noun={w.one} onClose={() => setAdding(false)} onMade={open} /> : null}
    </>
  );
}

// Templates ------------------------------------------------------------------------------------------------------------------

type Template = { id: string; name: string; is_default: boolean; created_at: string };
type Copied = Template & Record<string, unknown>;

/** What both template tables share: opening, adding, renaming, copying, deleting and the default. */
function useTemplates<T extends Template>(kind: Kind, columns: string) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const admin = ws.role !== "member";
  const list = useLoad(async () => must(await sb.from(kind).select(columns).eq("workspace_id", ws.id).order("created_at")) as unknown as T[], `${ws.id}:templates:${kind}`, `scr:${ws.id}:templates:${kind}`);
  const v = useViews(sb, ws.id, kind === "proposals" ? "proposal_template" : "contract_template");
  const open = (id: string) => router.push(`/${kind}/${id}`);
  async function change(id: string, part: object) {
    const { error } = await sb.from(kind).update(part).eq("id", id).select("id").single();
    if (error) throw new Error(plainError(error.message, "Couldn't save the template"));
    list.reload();
  }
  async function make(row: object) {
    const made = await attempt(() => sb.from(kind).insert({ workspace_id: ws.id, is_default: !list.data?.length, ...row }).select("id").single(), "Couldn't create it");
    if (made) open((made.data as { id: string }).id);
  }
  async function copy(ids: string[]) {
    const rows = (must(await sb.from(kind).select(kind === "proposals" ? "name, slides" : "name, body, file_id, pages, fields").in("id", ids)) as unknown as Copied[]).map((r) => ({ ...r, ...(kind === "proposals" ? { slides: copySlides(r.slides as Slide[]) } : {}), name: `${r.name} copy`.slice(0, 200), is_default: false, workspace_id: ws.id }));
    const { error } = await sb.from(kind).insert(rows).select("id");
    if (error) throw new Error(plainError(error.message, "Couldn't duplicate it"));
    list.reload();
  }
  const first: Column<T> = { key: "name", label: "Template", type: "text", first: true, icon: <Templates size={13} />, get: (t) => t.name, render: (t) => <Named icon={WORDS[kind].icon} name={t.name} /> };
  const preset: Column<T> = {
    key: "default",
    label: "Default",
    type: "checkbox",
    icon: <Star size={13} />,
    edit: admin ? { type: "checkbox", value: (t) => t.is_default, save: (t, on) => change(t.id, { is_default: Boolean(on) }) } : undefined,
    get: (t) => t.is_default,
    render: (t) => (t.is_default ? <Badge tone="brand">Default</Badge> : blank),
  };
  const can = admin
    ? {
        onRename: (t: T, name: string) => change(t.id, { name: name.trim().slice(0, 200) }),
        rowActions: [{ label: "Duplicate", icon: <Copy size={15} />, run: copy }],
        onDelete: (ids: string[]) =>
          deleteLater(`Deleted ${countOf(ids.length, "templates")}`, ids, async () => {
            const { error } = await sb.from(kind).delete().in("id", ids).select("id");
            if (error) throw new Error(error.message);
          }, list.reload),
        deleteNote: "Sent quotes are not affected.",
      }
    : {};
  return { list, v, open, make, first, preset, can, admin, created: dateColumn<T>("created", "Created", (t) => t.created_at) };
}

export function ProposalTemplates() {
  const { sb, ws } = useApp();
  type Proposal = Template & { slides: Slide[] };
  const t = useTemplates<Proposal>("proposals", "id, name, slides, is_default, created_at");
  const focus = readProfile(ws.profile).focus;
  async function add() {
    const { data } = await sb.from("workspaces").select("brand").eq("id", ws.id).single();
    await t.make({ name: planName(focus), slides: starter(readBrand(data?.brand).about, focus) });
  }
  const columns: Column<Proposal>[] = [t.first, t.preset, { key: "slides", label: "Slides", type: "number", icon: <Presentation size={13} />, get: (p) => p.slides.length, render: (p) => <span className="tabular-nums">{p.slides.length}</span> }, t.created];
  return <Table kind="proposals" tab="templates" noun="templates" list={t.list} columns={columns} v={t.v} empty="No templates yet" onOpen={(p) => t.open(p.id)} onNew={t.admin ? () => void add() : undefined} actions={t.admin ? <Button onClick={() => void add()}><Plus size={14} /> New template</Button> : null} {...t.can} />;
}

export function ContractTemplates() {
  const { sb, ws } = useApp();
  type Row = Template & Pick<Contract, "file_id" | "pages"> & { quotes: { count: number }[] };
  const t = useTemplates<Row>("contracts", "id, name, file_id, pages, is_default, created_at, quotes(count)");
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function upload(f: File | undefined) {
    if (!f || busy) return;
    setBusy(true);
    try {
      await t.make(await uploadContract(sb, ws, f));
    } catch (e) {
      notify(plainError(e instanceof Error ? e.message : "", "Upload failed"));
    }
    setBusy(false);
  }
  const add = () => void t.make({ name: "Service agreement" });
  const type = (k: Row) => (k.file_id ? "PDF" : "Text");
  const number = (key: string, label: string, icon: React.ReactNode, get: (k: Row) => number | null): Column<Row> => ({ key, label, type: "number", icon, get, render: (k) => (get(k) === null ? blank : <span className="tabular-nums">{get(k)}</span>) });
  const columns: Column<Row>[] = [
    t.first,
    t.preset,
    { key: "type", label: "Type", type: "select", icon: <Shapes size={13} />, options: ["Text", "PDF"], tones: { Text: "gray", PDF: "sky" }, get: type, render: (k) => <Badge tone={k.file_id ? "sky" : "gray"}>{type(k)}</Badge> },
    number("pages", "Pages", <ScrollText size={13} />, (k) => (k.file_id ? k.pages.length : null)),
    number("quotes", "Quotes", <FileIcon size={13} />, (k) => k.quotes[0]?.count ?? 0),
    t.created,
  ];
  return (
    <>
      <input ref={file} type="file" accept="application/pdf,.pdf" aria-label="Contract PDF" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
      <Table
        kind="contracts"
        tab="templates"
        noun="templates"
        list={t.list}
        columns={columns}
        v={t.v}
        empty="No templates yet"
        onOpen={(k) => t.open(k.id)}
        onNew={t.admin ? add : undefined}
        actions={
          t.admin ? (
            <>
              <Button variant="ghost" busy={busy} onClick={() => file.current?.click()}><Upload size={14} /> Upload PDF</Button>
              <Button onClick={add}><Plus size={14} /> New template</Button>
            </>
          ) : null
        }
        {...t.can}
      />
    </>
  );
}
