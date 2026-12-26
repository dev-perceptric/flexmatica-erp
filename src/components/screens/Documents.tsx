"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Copy, FileIcon, Folder, Hash, LayoutGrid, MoreHorizontal, Pencil, TableIcon, Trash, Plus, Presentation, ScrollText, Shapes, Star, Templates, Upload, User } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, type RecordName } from "../Records";
import { Badge, Button, ErrorNote, Loading, must, Page, Search, Segmented, TabNav, useApp, useLoad } from "../ui";
import { deleteLater, notify, useHidden } from "../Undo";
import type { Contract } from "@/lib/contracts/place";
import { uploadContract } from "@/lib/contracts/upload";
import { copySlides, type Slide } from "@/lib/proposal";
import { todayIn } from "@/lib/quotes";
import { plainError } from "@/lib/retry";
import { NewContract } from "./Agreement";
import { attempt } from "./quoteBits";
import { dateColumn, moneyColumn, statusColumn, type Sale } from "./saleColumns";
import { Menu } from "../RecordBits";
import { STAGE, STAGES, type Stage } from "@/lib/starters";
import { FolderTiles, MoveDialog, useFolders } from "./folderBits";
import { useKits } from "./proposalTemplates";
import { blank, clientColumn } from "./shared";
import { TemplateGallery, useKitActions } from "./TemplateGallery";

// Proposals and Contracts: a table of the ones clients have, and the templates they start from. Proposals are kept in
// folders, and their templates also show by their looks.

export type Kind = "proposals" | "contracts";
type Tab = "clients" | "templates";
export const CONTRACT = "id, name, body, file_id, pages, fields, is_default";

const WORDS = {
  proposals: { title: "Proposals", list: "Projects", one: "proposal", icon: <Presentation size={14} />, part: "proposal", signed: "Accepted" },
  contracts: { title: "Contracts", list: "Contracts", one: "contract", icon: <ScrollText size={14} />, part: "contract", signed: "Signed" },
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
        { value: "clients", label: WORDS[kind].list, icon: kind === "proposals" ? <Folder size={14} /> : WORDS[kind].icon },
        { value: "templates", label: "Templates", icon: <Templates size={14} /> },
      ]}
    />
  );
}

/** A table under the page's tabs, which is a ready sheet when it's empty. */
function Table<T extends { id: string }>({ kind, tab, noun, list, columns, v, actions, onOpen, above, crumb, tools, ...rest }: {
  kind: Kind;
  tab: Tab;
  noun: string;
  list: { data: T[] | null; error: string };
  columns: Column<T>[];
  v: ReturnType<typeof useViews>;
  actions: React.ReactNode;
  onOpen: (row: T) => void;
  /** Over the rows, also when there are none. */
  above?: React.ReactNode;
  /** The folder this is the inside of. */
  crumb?: { name: string; leave: () => void };
  /** Beside the search and filters. */
  tools?: React.ReactNode;
} & Pick<Parameters<typeof ListTable<T>>[0], "onNew" | "onRename" | "onDelete" | "deleteNote"> & { rowActions?: Parameters<typeof ListTable<T>>[0]["actions"] }) {
  const { rowActions, ...table } = rest;
  const hidden = useHidden();
  const all = list.data?.filter((r) => !hidden.has(r.id)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const w = WORDS[kind];
  return (
    <Page icon={crumb ? <Folder size={14} /> : w.icon} title={crumb?.name ?? w.title} back={crumb ? { label: w.title, onClick: crumb.leave } : undefined} flush tabs={<Tabs kind={kind} tab={tab} />} actions={actions} toolbar={<>{tools ? <span className="ml-2 flex">{tools}</span> : null}<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun={noun} /></>}>
      {list.error ? (
        <div className="p-4">
          <ErrorNote message={list.error} />
        </div>
      ) : null}
      {all ? above : null}
      {!all || !rows ? list.error ? null : <Loading shape="table" /> : <ListTable columns={columns} base={all} rows={rows} v={v} noun={noun} onOpen={onOpen} actions={rowActions} {...table} />}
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

type Row = Sale & { /** A contract without a quote. */ alone?: boolean; number: number | null; title: string; created_at: string; sent_at: string | null; viewed_at: string | null; signed_at: string | null; signed_by: string | null; sent_name: string | null; companies: RecordName | null; contacts: { name: string } | null; contracts: { name: string } | null; folder_id: string | null };

export function DocumentsScreen({ kind }: { kind: Kind }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<string[] | null>(null);
  const folders = useFolders();
  const at = useSearchParams().get("folder");
  const inside = kind === "proposals" ? folders.list.find((f) => f.id === at) : undefined;
  const list = useLoad(
    async () => {
      const quotes = allRows<Row>((a, b) => {
        const q = sb.from("quotes").select("id, number, title, status, lines, tax_bp, expires_on, currency, created_at, sent_at, viewed_at, signed_at, paid_at, half:half->signature->>at, folder_id, signed_by:signature->>name, sent_name:contract->>name, companies(id, name), contacts!quotes_contact_fkey(name), contracts(name)").eq("workspace_id", ws.id);
        return (kind === "proposals" ? q.neq("proposal", "[]") : q.or("contract_id.not.is.null,contract.not.is.null")).order("number", { ascending: false }).range(a, b) as never;
      });
      if (kind === "proposals") return quotes;
      const own = allRows<Omit<Row, "title" | "sent_name"> & { name: string }>((a, b) => sb.from("agreements").select("id, name, status, expires_on, created_at, sent_at, viewed_at, signed_at, half:sign1->>at, signed_by:sign1->>name, companies(id, name), contacts!agreements_contact_fkey(name)").eq("workspace_id", ws.id).order("created_at", { ascending: false }).order("id").range(a, b) as never);
      const alone = (await own).map((a): Row => ({ ...a, alone: true, title: a.name, sent_name: a.name, number: null, lines: [], tax_bp: 0, currency: ws.currency, paid_at: null, contracts: null, folder_id: null }));
      return [...alone, ...(await quotes)].sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    `${ws.id}:sales:${kind}`,
    `scr:${ws.id}:sales:${kind}`,
  );
  const v = useViews(sb, ws.id, kind === "proposals" ? "proposal" : "contract");
  const w = WORDS[kind];
  const name = (q: Row) => (kind === "proposals" ? q.title : (q.sent_name ?? q.contracts?.name ?? "Service agreement"));
  const signer = (q: Row) => q.signed_by ?? q.contacts?.name ?? null;
  const folderName = (q: Row) => folders.list.find((f) => f.id === q.folder_id)?.name ?? null;
  const columns: Column<Row>[] = [
    { key: "name", label: kind === "proposals" ? "Proposal" : "Contract", type: "text", first: true, icon: w.icon, get: name, render: (q) => <Named icon={w.icon} name={name(q)} /> },
    clientColumn<Row>(),
    statusColumn<Row>(todayIn(ws.timezone), w.signed),
    ...(kind === "proposals" && !inside
      ? [
          {
            key: "folder", label: "Folder", type: "select", icon: <Folder size={13} />, options: folders.list.map((f) => f.name),
            get: folderName, render: (q) => (folderName(q) ? <Badge>{folderName(q)}</Badge> : blank),
            edit: folders.list.length ? { type: "user", people: folders.list.map((f) => ({ value: f.id, label: f.name })), value: (q) => q.folder_id, save: async (q, to) => { if (await folders.file([q.id], (to as string | null) || null)) list.reload(); } } : undefined,
          } satisfies Column<Row>,
        ]
      : []),
    { key: "signer", label: "Signatory", type: "text", icon: <User size={13} />, get: signer, render: (q) => (signer(q) ? <span className="wrap-anywhere">{signer(q)}</span> : blank) },
    moneyColumn<Row>("month", "Monthly", ws.currency),
    moneyColumn<Row>("once", "One-time", ws.currency, { hide: kind === "contracts" }),
    dateColumn<Row>("sent", "Sent", (q) => q.sent_at),
    dateColumn<Row>("viewed", "Viewed", (q) => q.viewed_at, { hide: kind === "contracts" }),
    dateColumn<Row>("signed", w.signed, (q) => q.signed_at),
    dateColumn<Row>("expires", "Expiry", (q) => q.expires_on, { hide: true }),
    { key: "number", label: "Quote", type: "number", icon: <Hash size={13} />, get: (q) => q.number, render: (q) => (q.number ? <span className="text-muted tabular-nums">{q.number}</span> : blank) },
    dateColumn<Row>("created", "Created", (q) => q.created_at, { hide: true }),
  ];
  const open = (q: Row) => router.push(q.alone ? `/contracts/sign/${q.id}` : `/quotes/${q.id}?part=${w.part}`);
  const add = () => (kind === "proposals" ? router.push(`/proposals/new${inside ? `?folder=${inside.id}` : ""}`) : setAdding(true));
  const leave = () => router.push("/proposals");
  const files =
    kind === "proposals"
      ? {
          above: inside ? null : <FolderTiles folders={folders} onOpen={(id) => router.push(`/proposals?folder=${id}`)} />,
          crumb: inside ? { name: inside.name, leave } : undefined,
          rowActions: [{ label: "Move", icon: <Folder size={15} />, run: (ids: string[]) => setMoving(ids) }],
        }
      : {};
  const make = <Button onClick={add}><Plus size={14} /> New {w.one}</Button>;
  return (
    <>
      <Table
        kind={kind}
        tab="clients"
        noun={kind}
        list={{ ...list, data: inside ? (list.data?.filter((q) => q.folder_id === inside.id) ?? null) : list.data }}
        columns={columns}
        v={v}
        onOpen={open}
        onNew={add}
        actions={
          inside ? (
            <>
              <Menu label="Folder actions" icon={<MoreHorizontal size={16} />} items={[{ label: "Rename", icon: <Pencil size={14} />, onClick: () => void folders.rename(inside) }, { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void folders.remove(inside).then((gone) => { if (gone) { list.reload(); leave(); } }) }]} />
              {make}
            </>
          ) : make
        }
        {...files}
      />
      {adding ? <NewContract onClose={() => setAdding(false)} /> : null}
      {moving ? <MoveDialog folders={folders} ids={moving} at={moving.length === 1 ? (list.data?.find((q) => q.id === moving[0])?.folder_id ?? null) : null} onClose={() => setMoving(null)} onMoved={list.reload} /> : null}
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
    const rows = (must(await sb.from(kind).select(kind === "proposals" ? "name, slides, stage, about, guide" : "name, body, file_id, pages, fields").in("id", ids)) as unknown as Copied[]).map((r) => ({ ...r, ...(kind === "proposals" ? { slides: copySlides(r.slides as Slide[]) } : {}), name: `${r.name} copy`.slice(0, 200), is_default: false, workspace_id: ws.id }));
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
  return { list, v, open, make, change, first, preset, can, admin, created: dateColumn<T>("created", "Created", (t) => t.created_at) };
}

export function ProposalTemplates() {
  const [as, setAs] = useState<"gallery" | "table">("gallery");
  const pick = <Segmented value={as} onChange={setAs} options={[{ value: "gallery", label: "Gallery", icon: <LayoutGrid size={14} /> }, { value: "table", label: "Table", icon: <TableIcon size={14} /> }]} />;
  return as === "gallery" ? <Gallery pick={pick} /> : <ProposalTable pick={pick} />;
}

function Gallery({ pick }: { pick: React.ReactNode }) {
  const { ws } = useApp();
  const kits = useKits();
  const act = useKitActions(kits);
  const [find, setFind] = useState("");
  return (
    <Page
      icon={WORDS.proposals.icon}
      title="Proposals"
      flush
      tabs={<Tabs kind="proposals" tab="templates" />}
      toolbar={<div className="ml-2 flex flex-wrap items-center gap-2">{pick}<Search value={find} onChange={setFind} label="Template search" placeholder="Search" /></div>}
      actions={ws.role === "member" ? null : <Button onClick={() => void act.blank()}><Plus size={14} /> New template</Button>}
    >
      <TemplateGallery kits={kits} find={find} />
    </Page>
  );
}

function ProposalTable({ pick }: { pick: React.ReactNode }) {
  type Proposal = Template & { slides: Slide[]; stage: Stage; about: string };
  const kits = useKits();
  const act = useKitActions(kits);
  const t = useTemplates<Proposal>("proposals", "id, name, slides, stage, about, is_default, created_at");
  const stageOf = (label: unknown) => STAGES.find((x) => STAGE[x].label === label) ?? "proposal";
  const columns: Column<Proposal>[] = [
    t.first,
    {
      key: "stage", label: "Stage", type: "select", icon: <Shapes size={13} />, options: STAGES.map((x) => STAGE[x].label), tones: Object.fromEntries(STAGES.map((x) => [STAGE[x].label, STAGE[x].tone])),
      get: (p) => STAGE[p.stage].label, render: (p) => <Badge tone={STAGE[p.stage].tone}>{STAGE[p.stage].label}</Badge>,
      edit: t.admin ? { type: "select", options: STAGES.map((x) => STAGE[x].label), value: (p) => STAGE[p.stage].label, save: (p, to) => t.change(p.id, { stage: stageOf(to) }) } : undefined,
    },
    { key: "about", label: "Description", type: "text", icon: <ScrollText size={13} />, get: (p) => p.about, render: (p) => (p.about ? <span className="wrap-anywhere">{p.about}</span> : blank) },
    t.preset,
    { key: "slides", label: "Slides", type: "number", icon: <Presentation size={13} />, get: (p) => p.slides.length, render: (p) => <span className="tabular-nums">{p.slides.length}</span> },
    t.created,
  ];
  const add = () => void act.blank();
  return <Table kind="proposals" tab="templates" noun="templates" list={t.list} columns={columns} v={t.v} tools={pick} onOpen={(p) => t.open(p.id)} onNew={t.admin ? add : undefined} actions={t.admin ? <Button onClick={add}><Plus size={14} /> New template</Button> : null} {...t.can} />;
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
