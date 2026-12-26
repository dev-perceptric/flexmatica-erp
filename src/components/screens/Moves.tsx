"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { Bell, Calendar, CalendarCheck, Check, CircleDashed, Dollar, Mail, Package, Undo, Unlink, Upload, User, Users, X } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, type RecordName } from "../Records";
import { Badge, Button, Empty, ErrorNote, Loading, Page, useApp, useLoad, type Tone } from "../ui";
import { notify } from "../Undo";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { moveState, type MoveState } from "@/lib/moves";
import type { Move } from "@/lib/openQuote";
import { box, todayIn, type Line } from "@/lib/quotes";
import { STATES } from "./moveBits";
import { attempt } from "./quoteBits";
import { blank, clientColumn, day } from "./shared";

type Row = {
  quote_id: string;
  stop: Move["stop"];
  ended_at: string | null;
  closed_at: string | null;
  created_at: string;
  companies: RecordName | null;
  quotes: { number: number; title: string; lines: Line[]; tax_bp: number; currency: string; status: string; start_on: string; expires_on: string | null; pay_by: string | null; sent_at: string | null; signed_at: string | null; paid_at: string | null; contacts: { name: string; email: string | null } | null; billing_parts: { from_on: string } | null };
};
type Item = Row & { id: string; state: MoveState };
const OLD = { end: ["To end", "amber"], ended: ["Ended", "green"], client: ["Cancelled by client", "gray"], active: ["Active", "gray"] } as const satisfies Record<string, readonly [string, Tone]>;
/** The payment they make today: ours to end once the new one is in place. */
const oldOf = (r: Item): keyof typeof OLD => (r.ended_at ? "ended" : r.state !== "ready" ? "active" : r.stop === "client" ? "client" : "end");
const PENDING: MoveState[] = ["sent", "viewed", "changes", "confirmed", "expired"];

/** Everyone who was moved in: who has confirmed, who hasn't, and which old payments still have to end. */
export function MovesScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const canMail = useMail();
  const [busy, setBusy] = useState(false);
  const today = todayIn(ws.timezone);
  const list = useLoad(
    async () => (await allRows<Row>((a, b) => sb.from("moves").select("quote_id, stop, ended_at, closed_at, created_at, companies(id, name), quotes(number, title, lines, tax_bp, currency, status, start_on, expires_on, pay_by, sent_at, signed_at, paid_at, contacts!quotes_contact_fkey(name, email), billing_parts(from_on))").eq("workspace_id", ws.id).order("created_at", { ascending: false }).order("quote_id").range(a, b) as never)).map((r): Item => ({ ...r, id: r.quote_id, state: moveState(r.quotes, Boolean(r.closed_at), today) }))
        // The newest sheet first, and each in its own order.
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.quotes.number - b.quotes.number),
    `${ws.id}:moves`,
    `scr:${ws.id}:moves`,
  );
  const v = useViews(sb, ws.id, "move", {
    presets: [
      { id: "pending", name: "Pending", config: { filters: [{ key: "status", op: "in", values: PENDING.map((s) => STATES[s].label) }] } },
      { id: "confirmed", name: "Confirmed", config: { filters: [{ key: "status", op: "is", value: STATES.ready.label }] } },
      { id: "old", name: "Old payments to end", config: { filters: [{ key: "old", op: "is", value: OLD.end[0] }] } },
    ],
  });
  const admin = ws.role !== "member";
  const total = (r: Item) => box(r.quotes.lines, "month", r.quotes.tax_bp).total;
  const first = (r: Item) => r.quotes.billing_parts?.from_on ?? r.quotes.start_on;
  const columns: Column<Item>[] = [
    { ...clientColumn<Item>(), first: true },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, width: 170, options: Object.values(STATES).map((s) => s.label), tones: Object.fromEntries(Object.values(STATES).map((s) => [s.label, s.tone])), get: (r) => STATES[r.state].label, render: (r) => <Badge tone={STATES[r.state].tone}>{STATES[r.state].label}</Badge> },
    { key: "monthly", label: "Monthly", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (r) => Number(fromMinor(total(r), r.quotes.currency)), render: (r) => <span className="tabular-nums">{formatMoney(total(r), r.quotes.currency)}</span> },
    { key: "first", label: "First payment", type: "date", icon: <CalendarCheck size={13} />, get: first, render: (r) => day(first(r)) },
    { key: "old", label: "Old payment", type: "select", icon: <Unlink size={13} />, width: 150, options: Object.values(OLD).map((o) => o[0]), tones: Object.fromEntries(Object.values(OLD).map((o) => [o[0], o[1]])), get: (r) => (r.state === "closed" ? null : OLD[oldOf(r)][0]), render: (r) => (r.state === "closed" ? blank : <Badge tone={OLD[oldOf(r)][1]}>{OLD[oldOf(r)][0]}</Badge>) },
    { key: "services", label: "Services", type: "text", width: 220, icon: <Package size={13} />, get: (r) => r.quotes.title, render: (r) => <span className="wrap-anywhere">{r.quotes.title}</span> },
    { key: "contact", label: "Contact", type: "text", icon: <User size={13} />, get: (r) => r.quotes.contacts?.name ?? null, render: (r) => r.quotes.contacts?.name ?? blank },
    { key: "email", label: "Email", type: "text", width: 200, icon: <Mail size={13} />, hide: true, get: (r) => r.quotes.contacts?.email ?? null, render: (r) => r.quotes.contacts?.email ?? blank },
    { key: "sent", label: "Invited", type: "date", icon: <Calendar size={13} />, get: (r) => r.quotes.sent_at, render: (r) => day(r.quotes.sent_at) ?? blank },
    { key: "signed", label: "Confirmed on", type: "date", icon: <Calendar size={13} />, hide: true, get: (r) => r.quotes.signed_at, render: (r) => day(r.quotes.signed_at) ?? blank },
  ];
  const all = list.data;
  const rows = all ? applyView(all, columns, v.config) : null;
  const waiting = all?.filter((r) => PENDING.includes(r.state) && r.state !== "changes") ?? [];
  const chosen = (ids: string[]) => (all ?? []).filter((r) => ids.includes(r.id));

  async function remind(ids: string[] | null) {
    if (busy) return;
    if (ids && !chosen(ids).some((r) => waiting.includes(r))) return notify("Only clients without a confirmation can be reminded");
    setBusy(true);
    const done = await attempt(() => sb.rpc("moves_remind", { p_ws: ws.id, p_quotes: ids }), "Couldn't send the reminders");
    setBusy(false);
    if (!done) return;
    notify((done.data as number) ? `Reminders sent to ${countOf(done.data as number, "clients")}` : "Everyone was emailed within the last day");
    list.reload();
  }
  async function ended(ids: string[], on: boolean) {
    const mine = chosen(ids).filter((r) => r.state === "ready" && Boolean(r.ended_at) !== on);
    if (!mine.length) return notify(on ? "Only confirmed clients have an old payment to end" : "No ended payments selected");
    const done = await attempt(() => sb.rpc("moves_ended", { p_ws: ws.id, p_quotes: mine.map((r) => r.id), p_on: on }));
    if (!done) return;
    notify(`${countOf(mine.length, "old payments")} marked as ${on ? "ended" : "active"}`, on ? { label: "Undo", run: () => void ended(ids, false) } : undefined);
    list.reload();
  }
  async function withdraw(ids: string[]) {
    const mine = chosen(ids).filter((r) => PENDING.includes(r.state));
    if (!mine.length) return notify("A confirmed client can't be withdrawn. Billing is on the client page.");
    if (!(await askConfirm(`Withdraw ${countOf(mine.length, "invitations")}?`, { body: "The client pages close. Current payments are not affected.", ok: "Withdraw", danger: true }))) return;
    const done = await attempt(() => sb.rpc("moves_withdraw", { p_ws: ws.id, p_quotes: mine.map((r) => r.id) }), "Couldn't withdraw them");
    if (done) notify(`${countOf(done.data as number, "invitations")} withdrawn`);
    list.reload();
  }
  return (
    <Page
      icon={<Users size={14} />}
      title="Moved clients"
      crumbs={[{ label: "Clients", onClick: () => router.push("/clients") }]}
      flush
      actions={
        admin ? (
          <>
            {waiting.length && canMail ? (
              <Button variant="ghost" busy={busy} onClick={() => void remind(null)}>
                <Bell size={14} /> Remind {waiting.length} pending
              </Button>
            ) : null}
            <Button onClick={() => router.push("/clients/moves/new")}>
              <Upload size={14} /> Move clients in
            </Button>
          </>
        ) : null
      }
      toolbar={all?.length ? <ViewBar columns={columns} v={v} base={all} count={rows?.length} noun="clients" /> : undefined}
    >
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!all || !rows ? (
        list.error ? null : <Loading shape="table" />
      ) : !all.length ? (
        <Empty figure="plot" title="No moved clients" action={admin ? <Button onClick={() => router.push("/clients/moves/new")}><Upload size={14} /> Move clients in</Button> : undefined}>
          Clients who already pay by another system confirm their services and add a payment method on one page.
        </Empty>
      ) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="clients"
          onOpen={(r) => router.push(`/clients/moves/${r.id}`)}
          actions={
            admin
              ? [
                  { label: "Old payment ended", icon: <Check size={15} />, run: (ids) => void ended(ids, true) },
                  { label: "Old payment active", icon: <Undo size={15} />, run: (ids) => void ended(ids, false) },
                  ...(canMail ? [{ label: "Send reminder", icon: <Bell size={15} />, run: (ids: string[]) => void remind(ids) }] : []),
                  { label: "Withdraw", icon: <X size={15} />, run: (ids) => void withdraw(ids) },
                ]
              : undefined
          }
        />
      )}
    </Page>
  );
}
