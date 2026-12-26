"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMail } from "../Db";
import { Bell, Calendar, CalendarCheck, CircleDashed, Dollar, Package, Plus, Trending, X } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, type RecordName } from "../Records";
import { Badge, Button, ErrorNote, Loading, Page, useApp, useLoad, type Tone } from "../ui";
import { askConfirm } from "../Dialogs";
import { notify } from "../Undo";
import { formatMoney, fromMinor } from "@/lib/books/money";
import { firstCharge } from "@/lib/raises";
import { attempt } from "./quoteBits";
import { blank, clientColumn, day } from "./shared";

type Item = { name?: string; qty?: number; was?: number; price: number };
type Row = {
  id: string;
  company_id: string;
  state: "open" | "approved" | "declined" | "cancelled";
  items: Item[];
  from_on: string | null;
  applied_at: string | null;
  created_at: string;
  answered_at: string | null;
  companies: RecordName | null;
  billing: { currency: string; next_on: string; anchor: number; status: string } | null;
};
const STATES: Record<Row["state"], { label: string; tone: Tone }> = { open: { label: "Pending", tone: "violet" }, approved: { label: "Approved", tone: "green" }, declined: { label: "Declined", tone: "red" }, cancelled: { label: "Cancelled", tone: "gray" } };
const sum = (r: Row, of: "was" | "price") => r.items.reduce((n, i) => n + (i[of] ?? 0) * (i.qty ?? 1), 0);

/** Every increase a client was asked to approve, and what they said. */
export function IncreasesScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const canMail = useMail();
  const [busy, setBusy] = useState(false);
  const list = useLoad(
    // A change belongs to a client through their billing.
    async () => (await allRows<Omit<Row, "companies"> & { billing: { companies: RecordName | null } | null }>((a, b) => sb.from("billing_changes").select("id, company_id, state, items, from_on, applied_at, created_at, answered_at, billing(currency, next_on, anchor, status, companies(id, name))").eq("workspace_id", ws.id).order("created_at", { ascending: false }).order("id").range(a, b))).map((r): Row => ({ ...r, companies: r.billing?.companies ?? null })),
    `${ws.id}:increases`,
    `scr:${ws.id}:increases`,
  );
  const v = useViews(sb, ws.id, "increase", {
    presets: (["open", "approved", "declined"] as const).map((s) => ({ id: s, name: STATES[s].label, config: { filters: [{ key: "status", op: "is" as const, value: STATES[s].label }] } })),
  });
  const admin = ws.role !== "member";
  const cur = (r: Row) => r.billing?.currency ?? ws.currency;
  const starts = (r: Row) => (r.state === "declined" || r.state === "cancelled" ? null : r.applied_at ? r.applied_at.slice(0, 10) : r.billing ? firstCharge(r.billing.next_on, r.from_on ?? r.billing.next_on, r.billing.anchor) : r.from_on);
  const price = (key: string, label: string, get: (r: Row) => number, hide = false): Column<Row> => ({ key, label, type: "currency", currency: ws.currency, icon: <Dollar size={13} />, hide, get: (r) => Number(fromMinor(get(r), cur(r))), render: (r) => <span className="tabular-nums">{formatMoney(get(r), cur(r))}</span> });
  const columns: Column<Row>[] = [
    { ...clientColumn<Row>(), first: true },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: Object.values(STATES).map((s) => s.label), tones: Object.fromEntries(Object.values(STATES).map((s) => [s.label, s.tone])), get: (r) => STATES[r.state].label, render: (r) => <Badge tone={STATES[r.state].tone}>{STATES[r.state].label}</Badge> },
    { key: "services", label: "Services", type: "text", width: 220, icon: <Package size={13} />, get: (r) => r.items.map((i) => i.name).filter(Boolean).join(", ") || null, render: (r) => <span className="wrap-anywhere">{r.items.map((i) => i.name).filter(Boolean).join(", ") || blank}</span> },
    price("was", "Current price", (r) => sum(r, "was")),
    price("price", "New price", (r) => sum(r, "price")),
    { ...price("more", "Increase", (r) => sum(r, "price") - sum(r, "was")), render: (r) => <span className="text-success tabular-nums">+{formatMoney(sum(r, "price") - sum(r, "was"), cur(r))}</span> },
    { key: "from", label: "Effective date", type: "date", icon: <CalendarCheck size={13} />, get: starts, render: (r) => day(starts(r)) ?? blank },
    { key: "asked", label: "Requested", type: "date", icon: <Calendar size={13} />, get: (r) => r.created_at, render: (r) => day(r.created_at) },
    { key: "answered", label: "Answered", type: "date", icon: <Calendar size={13} />, hide: true, get: (r) => r.answered_at, render: (r) => day(r.answered_at) ?? blank },
  ];
  const all = list.data;
  const rows = all ? applyView(all, columns, v.config) : null;
  const pending = all?.filter((r) => r.state === "open").length ?? 0;
  async function remind() {
    if (busy) return;
    setBusy(true);
    const done = await attempt(() => sb.rpc("price_remind", { p_ws: ws.id }), "Couldn't send the reminders");
    setBusy(false);
    if (done) notify((done.data as number) ? `Reminders sent to ${countOf(done.data as number, "clients")}` : "Everyone was emailed within the last day");
  }
  async function cancel(ids: string[]) {
    const live = (all ?? []).filter((r) => ids.includes(r.id) && (r.state === "open" || (r.state === "approved" && !r.applied_at)));
    if (!live.length) return notify("Only pending and scheduled increases can be cancelled");
    if (!(await askConfirm(`Cancel ${countOf(live.length, "increases")}?`, { body: "Current prices stay in place.", ok: "Cancel increases", cancel: "Keep", danger: true }))) return;
    let done = 0;
    for (const r of live) if (await attempt(() => sb.rpc("billing_price_cancel", { p_company: r.company_id }))) done++;
    if (done) notify(`${countOf(done, "increases")} cancelled`);
    list.reload();
  }
  return (
    <Page
      icon={<Trending size={14} />}
      title="Price increases"
      crumbs={[{ label: "Clients", onClick: () => router.push("/clients") }]}
      flush
      actions={
        admin ? (
          <>
            {pending && canMail ? (
              <Button variant="ghost" busy={busy} onClick={() => void remind()}>
                <Bell size={14} /> Remind {pending} pending
              </Button>
            ) : null}
            <Button onClick={() => router.push("/clients/increases/new")}>
              <Plus size={14} /> New increase
            </Button>
          </>
        ) : null
      }
      toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="increases" />}
    >
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!all || !rows ? list.error ? null : <Loading shape="table" /> : <ListTable columns={columns} base={all} rows={rows} v={v} noun="increases" onOpen={(r) => router.push(`/clients/${r.company_id}/billing`)} actions={admin ? [{ label: "Cancel increase", icon: <X size={15} />, run: cancel }] : undefined} />}
    </Page>
  );
}
