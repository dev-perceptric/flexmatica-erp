"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { askConfirm } from "../Dialogs";
import { Bank, Calculator, Calendar, CalendarCheck, CircleAlert, CircleDashed, Dollar, ExternalLink, Hash, Percent, Receipt, Refresh, Shapes, User, UserPlus, X } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Modal } from "../Overlay";
import { allRows, type RecordName } from "../Records";
import { Select } from "../Select";
import { Badge, Button, ErrorNote, Field, Loading, Page, Property, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { NAMES, type Provider } from "@/lib/composio";
import { ENTRY, entryLink, STATE, type EntryKind, type EntryState } from "@/lib/syncWords";
import { blank, clientColumn, day } from "./shared";
import { useAccounting } from "./useAccounting";

type Row = { id: string; kind: EntryKind; state: EntryState; company_id: string | null; client: string | null; number: string | null; day: string; amount: number; currency: string; note: string | null; need: string | null; remote_id: string | null; remote_number: string | null; sent_at: string | null; invoice_id: string | null; companies: RecordName | null };
type Match = { company_id: string; remote_name: string | null; choices: { id: string; name: string }[] };
/** Money that leaves the agency's account at Stripe, or a bill that's taken back, is below zero. */
const OUT: EntryKind[] = ["void", "unpay", "refund", "fee"];
const signed = (r: Row) => (OUT.includes(r.kind) ? -r.amount : r.amount);
const NEW = "new";

/** Everything that went to the agency's books, or still has to. */
export function SyncEntries() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const ask = useAccounting();
  const [open, setOpen] = useState<string | null>(null);
  const list = useLoad(async () => {
    const [rows, books, matches] = await Promise.all([
      allRows<Row>((a, b) => sb.from("book_items").select("id, kind, state, company_id, client, number, day, amount, currency, note, need, remote_id, remote_number, sent_at, invoice_id, companies(id, name)").eq("workspace_id", ws.id).order("day", { ascending: false }).order("created_at", { ascending: false }).order("number", { ascending: false }).order("id").range(a, b)),
      sb.from("books").select("provider").eq("workspace_id", ws.id).maybeSingle(),
      allRows<Match>((a, b) => sb.from("book_clients").select("company_id, remote_name, choices").eq("workspace_id", ws.id).order("company_id").range(a, b)),
    ]);
    return { rows, provider: (books.data?.provider ?? null) as Provider | null, matches: new Map(matches.map((m) => [m.company_id, m])) };
  }, `${ws.id}:book-items`);
  const label = (s: EntryState) => STATE[s].label;
  const v = useViews(sb, ws.id, "book", {
    presets: [
      { id: "review", name: "To review", config: { filters: [{ key: "status", op: "in", value: "", values: [label("failed"), label("needs")] }] } },
      { id: "pending", name: label("waiting"), config: { filters: [{ key: "status", op: "is", value: label("waiting") }] } },
      { id: "synced", name: label("sent"), config: { filters: [{ key: "status", op: "is", value: label("sent") }] } },
    ],
  });
  const states = Object.values(STATE);
  const kinds = Object.values(ENTRY);
  const columns: Column<Row>[] = [
    { key: "kind", label: "Entry", type: "select", first: true, icon: <Shapes size={13} />, options: kinds, get: (r) => ENTRY[r.kind], render: (r) => <span className="font-medium">{ENTRY[r.kind]}{r.number && r.kind === "invoice" ? ` ${r.number}` : ""}</span> },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: states.map((s) => s.label), tones: Object.fromEntries(states.map((s) => [s.label, s.tone])), get: (r) => label(r.state), render: (r) => <Badge tone={STATE[r.state].tone}>{label(r.state)}</Badge> },
    { key: "note", label: "Note", type: "text", width: 280, icon: <CircleAlert size={13} />, get: (r) => r.note, render: (r) => (r.note ? <span className="wrap-anywhere">{r.note}</span> : blank) },
    { ...clientColumn<Row>(), get: (r) => r.companies?.name ?? r.client, render: (r) => (r.companies ? clientColumn<Row>().render!(r) : r.client ? <span className="wrap-anywhere">{r.client}</span> : blank) },
    { key: "amount", label: "Amount", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (r) => Number(fromMinor(signed(r), r.currency)), render: (r) => <span className="tabular-nums">{formatMoney(signed(r), r.currency)}</span> },
    { key: "day", label: "Date", type: "date", icon: <Calendar size={13} />, get: (r) => r.day, render: (r) => day(r.day) },
    { key: "number", label: "Invoice", type: "text", icon: <Hash size={13} />, hide: true, get: (r) => r.number, render: (r) => r.number ?? blank },
    { key: "sent", label: "Synced on", type: "date", icon: <CalendarCheck size={13} />, get: (r) => r.sent_at, render: (r) => day(r.sent_at) ?? blank },
  ];
  const all = list.data?.rows;
  const rows = all ? applyView(all, columns, v.config) : null;
  const app = list.data?.provider ? NAMES[list.data.provider] : "Accounting";

  async function send(step: string, more: object, said: (n?: number) => string): Promise<boolean> {
    const r = await ask(step, more);
    if (r.error) {
      notify(r.error);
      return false;
    }
    notify(said(r.count));
    // What was asked for runs on the server. The list shows it a moment later.
    setTimeout(list.reload, step === "skip" ? 0 : 1500);
    return true;
  }
  const again = async (ids: string[]) => {
    const some = (all ?? []).filter((r) => ids.includes(r.id) && r.state !== "sent").map((r) => r.id);
    if (!some.length) return void notify("These entries are synced already");
    await send("retry", { ids: some }, () => `Syncing ${countOf(some.length, "entries")}`);
  };
  const skip = async (ids: string[]) => {
    const some = (all ?? []).filter((r) => ids.includes(r.id) && r.state !== "sent" && r.state !== "skipped").map((r) => r.id);
    if (!some.length) return void notify("Synced entries can't be skipped");
    if (!(await askConfirm(`Skip ${countOf(some.length, "entries")}?`, { body: `They won't be sent to ${app}. Payments of a skipped invoice are skipped as well.`, ok: "Skip" }))) return;
    await send("skip", { ids: some }, () => `${countOf(some.length, "entries")} skipped`);
  };
  const failed = all?.filter((r) => r.state === "failed") ?? [];
  const row = all?.find((r) => r.id === open);
  return (
    <Page
      icon={<Calculator size={14} />}
      title={`${app} entries`}
      crumbs={[{ label: "Settings", onClick: () => router.push("/settings/accounting") }]}
      flush
      actions={
        failed.length ? (
          <Button onClick={() => void again(failed.map((r) => r.id))}>
            <Refresh size={14} /> Retry {failed.length} failed
          </Button>
        ) : null
      }
      toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="entries" />}
    >
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!all || !rows ? list.error ? null : <Loading shape="table" /> : <ListTable columns={columns} base={all} rows={rows} v={v} noun="entries" openId={open} onOpen={(r) => setOpen(r.id)} actions={[{ label: "Sync again", icon: <Refresh size={15} />, run: again }, { label: "Skip", icon: <X size={15} />, run: skip }]} />}
      {row && list.data?.provider ? <Entry key={row.id} r={row} provider={list.data.provider} match={row.company_id ? list.data.matches.get(row.company_id) : undefined} send={send} skip={skip} onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}

/** One entry: what it is, what came of it, and the one thing to do about it. */
function Entry({ r, provider, match, send, skip, onClose }: { r: Row; provider: Provider; match?: Match; send: (step: string, more: object, said: () => string) => Promise<boolean>; skip: (ids: string[]) => Promise<void>; onClose: () => void }) {
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const app = NAMES[provider];
  const person = provider === "xero" ? "Contact" : "Customer";
  const link = r.state === "sent" ? entryLink(provider, r.kind, r.remote_id, r.amount) : null;
  const choosing = r.state === "needs" && r.need === "client";
  const act = async (step: string, more: object, said: string) => {
    if (busy) return;
    setBusy(true);
    if (await send(step, more, () => said)) onClose();
    else setBusy(false);
  };
  const plain = (text: React.ReactNode) => <span className="px-2 py-1.5 wrap-anywhere">{text}</span>;
  return (
    <Modal
      title={r.kind === "invoice" && r.number ? `Invoice ${r.number}` : ENTRY[r.kind]}
      onClose={onClose}
      locked={busy}
      submit={choosing}
      footer={
        <>
          {r.state === "failed" || r.state === "needs" || r.state === "waiting" ? (
            <Button variant="ghost" disabled={busy} onClick={() => { onClose(); void skip([r.id]); }}>
              <X size={14} /> Skip
            </Button>
          ) : null}
          {choosing ? (
            <Button busy={busy} disabled={!picked} onClick={() => void act("client", { company: r.company_id, remote: picked }, `${person} saved`)}>
              <UserPlus size={14} /> Save {person.toLowerCase()}
            </Button>
          ) : r.need?.startsWith("tax:") && r.state === "needs" ? (
            <Link href="/settings/accounting" className="inline-flex"><Button><Percent size={14} /> Match tax rates</Button></Link>
          ) : link ? (
            <Button onClick={() => window.open(link, "_blank", "noopener")}>
              <ExternalLink size={14} /> Open in {app}
            </Button>
          ) : r.state === "sent" ? (
            <Button variant="ghost" onClick={onClose}>Close</Button>
          ) : (
            <Button busy={busy} onClick={() => void act("retry", { ids: [r.id] }, "Sync started")}>
              <Refresh size={14} /> {r.state === "failed" ? "Retry" : "Sync now"}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-0.5">
        <Property icon={<CircleDashed />} label="Status"><span className="px-2"><Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge></span></Property>
        {r.note ? <Property icon={<CircleAlert />} label={r.state === "failed" ? "Reason" : "Note"}>{plain(r.note)}</Property> : null}
        {r.client ? <Property icon={<User />} label="Client">{r.company_id ? <Link href={`/clients/${r.company_id}/billing`} className="px-2 py-1.5 font-medium wrap-anywhere hover:underline">{r.companies?.name ?? r.client}</Link> : plain(r.client)}</Property> : null}
        {match?.remote_name ? <Property icon={<User />} label={person}>{plain(match.remote_name)}</Property> : null}
        {r.number && r.kind !== "invoice" ? <Property icon={<Receipt />} label="Invoice">{plain(r.number)}</Property> : null}
        <Property icon={<Dollar />} label="Amount">{plain(<span className="tabular-nums">{formatMoney(signed(r), r.currency)}</span>)}</Property>
        <Property icon={<Calendar />} label="Date">{plain(day(r.day))}</Property>
        {r.sent_at ? <Property icon={<CalendarCheck />} label="Synced on">{plain(day(r.sent_at))}</Property> : null}
        {r.remote_number && r.remote_number !== r.number ? <Property icon={<Bank />} label={`Number in ${app}`}>{plain(r.remote_number)}</Property> : null}
      </div>
      {choosing ? (
        <div className="mt-4">
          <Field icon={<User />} label={`${person} in ${app}`}>
            <Select ariaLabel={`${person} in ${app}`} value={picked} onChange={setPicked} options={[...(match?.choices ?? []).map((c) => ({ value: c.id, label: c.name })), { value: NEW, label: `New: ${r.client}` }]} />
          </Field>
        </div>
      ) : null}
    </Modal>
  );
}
