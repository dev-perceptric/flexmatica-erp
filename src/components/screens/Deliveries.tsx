"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Activity, Calendar, CircleAlert, CircleDashed, Hash, LinkIcon, Refresh, User, Webhook } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Modal } from "../Overlay";
import { allRows, type RecordName } from "../Records";
import { Badge, Button, CopyButton, ErrorNote, Field, Loading, Page, Property, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { DELIVERY, EVENT_LABEL, EVENTS, hostOf, TASK_EVENTS, type DeliveryState, type EventType } from "@/lib/events";
import { fmtDateTime } from "@/lib/format";
import { blank, clientColumn } from "./shared";
import { useIntegrations } from "./useIntegrations";

type Row = {
  id: string; /** A project's own channel. */ channel_id: string | null; state: DeliveryState; tries: number; next_at: string; answer: number | null; note: string | null; sent_at: string | null; created_at: string; company_id: string | null; companies: RecordName | null;
  hooks: { kind: "web" | "slack"; url: string | null; channel_name: string | null; active: boolean };
  events: { id: string; type: EventType; at: string; path: string; test: boolean; data: object };
};
const target = (r: Row) => (r.channel_id ? `Slack channel of ${(r.events.data as { project?: { name: string } }).project?.name ?? "a project"}` : r.hooks.kind === "slack" ? `Slack${r.hooks.channel_name ? ` #${r.hooks.channel_name}` : ""}` : hostOf(r.hooks.url!));
const answered = (r: Row) => r.note ?? (r.answer ? String(r.answer) : null);

/** Everything that went to other apps in the last 30 days, or still has to. */
export function Deliveries() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const ask = useIntegrations();
  const [open, setOpen] = useState<string | null>(null);
  const list = useLoad(async () => {
    const rows = await allRows<Omit<Row, "company_id" | "companies"> & { events: Row["events"] & { company_id: string | null; companies: RecordName | null } }>((a, b) =>
      sb.from("deliveries").select("id, state, tries, next_at, answer, note, sent_at, created_at, channel_id, hooks(kind, url, channel_name, active), events(id, type, at, path, test, data, company_id, companies(id, name))").eq("workspace_id", ws.id).order("created_at", { ascending: false }).order("id").range(a, b));
    return rows.map((r): Row => ({ ...r, company_id: r.events.company_id, companies: r.events.companies }));
  }, `${ws.id}:deliveries`);
  const label = (s: DeliveryState) => DELIVERY[s].label;
  const only = (s: DeliveryState) => ({ filters: [{ key: "status", op: "is" as const, value: label(s) }] });
  const v = useViews(sb, ws.id, "delivery", { presets: [{ id: "failed", name: label("failed"), config: only("failed") }, { id: "pending", name: label("waiting"), config: only("waiting") }, { id: "delivered", name: label("sent"), config: only("sent") }] });
  const states = Object.values(DELIVERY);
  const columns: Column<Row>[] = [
    { key: "event", label: "Event", type: "select", first: true, icon: <Activity size={13} />, options: [...EVENTS, ...TASK_EVENTS].map((e) => e.label), get: (r) => EVENT_LABEL[r.events.type], render: (r) => <span className="flex items-center gap-2 font-medium">{EVENT_LABEL[r.events.type]}{r.events.test ? <Badge tone="gray">Test</Badge> : null}</span> },
    { key: "status", label: "Status", type: "select", icon: <CircleDashed size={13} />, options: states.map((s) => s.label), tones: Object.fromEntries(states.map((s) => [s.label, s.tone])), get: (r) => label(r.state), render: (r) => <Badge tone={DELIVERY[r.state].tone}>{label(r.state)}</Badge> },
    { key: "answer", label: "Response", type: "text", width: 240, icon: <CircleAlert size={13} />, get: answered, render: (r) => (answered(r) ? <span className="wrap-anywhere">{answered(r)}</span> : blank) },
    { key: "to", label: "Sent to", type: "text", icon: <LinkIcon size={13} />, get: target, render: (r) => <span className="wrap-anywhere">{target(r)}</span> },
    { ...clientColumn<Row>(), get: (r) => r.companies?.name ?? null },
    { key: "at", label: "Date", type: "date", width: 170, icon: <Calendar size={13} />, get: (r) => r.events.at, render: (r) => fmtDateTime(r.events.at) },
    { key: "tries", label: "Attempts", type: "number", icon: <Hash size={13} />, hide: true, get: (r) => r.tries, render: (r) => <span className="tabular-nums">{r.tries}</span> },
  ];
  const all = list.data;
  const rows = all ? applyView(all, columns, v.config) : null;
  const failed = all?.filter((r) => r.state === "failed" && !r.events.test && r.hooks.active) ?? [];
  async function retry(ids: string[]): Promise<void> {
    const some = (all ?? []).filter((r) => ids.includes(r.id) && r.state !== "sent" && !r.events.test).map((r) => r.id);
    if (!some.length) return void notify("These events are delivered already");
    const r = await ask("retry", { ids: some });
    notify(r.error ?? (r.count ? `Sending ${countOf(r.count, "events")}` : "Resume the connection first"));
    // The server sends them within seconds.
    if (r.count) setTimeout(list.reload, 5000);
    list.reload();
  }
  const row = all?.find((r) => r.id === open);
  return (
    <Page
      icon={<Webhook size={14} />}
      title="Deliveries"
      crumbs={[{ label: "Settings", onClick: () => router.push("/settings/integrations") }]}
      flush
      actions={
        failed.length ? (
          <Button onClick={() => void retry(failed.map((r) => r.id))}>
            <Refresh size={14} /> Retry {failed.length} failed
          </Button>
        ) : null
      }
      toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="deliveries" />}
    >
      {list.error ? <div className="p-4"><ErrorNote message={list.error} /></div> : null}
      {!all || !rows ? list.error ? null : <Loading shape="table" /> : <ListTable columns={columns} base={all} rows={rows} v={v} noun="deliveries" openId={open} onOpen={(r) => setOpen(r.id)} actions={[{ label: "Send again", icon: <Refresh size={15} />, run: retry }]} />}
      {row ? <Delivery key={row.id} r={row} retry={retry} onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}

function Delivery({ r, retry, onClose }: { r: Row; retry: (ids: string[]) => Promise<void>; onClose: () => void }) {
  const data = JSON.stringify(r.events.data, null, 2);
  const plain = (x: React.ReactNode) => <span className="px-2 py-1.5 wrap-anywhere">{x}</span>;
  const again = r.state !== "sent" && !r.events.test;
  return (
    <Modal
      title={EVENT_LABEL[r.events.type]}
      onClose={onClose}
      footer={
        again ? (
          <Button onClick={() => { onClose(); void retry([r.id]); }}>
            <Refresh size={14} /> {r.state === "failed" ? "Retry" : "Send now"}
          </Button>
        ) : (
          <Button variant="ghost" onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="space-y-0.5">
        <Property icon={<CircleDashed />} label="Status"><span className="flex items-center gap-2 px-2"><Badge tone={DELIVERY[r.state].tone}>{DELIVERY[r.state].label}</Badge>{r.events.test ? <Badge tone="gray">Test</Badge> : null}</span></Property>
        {answered(r) ? <Property icon={<CircleAlert />} label="Response">{plain(answered(r))}</Property> : null}
        <Property icon={<LinkIcon />} label="Sent to">{plain(r.hooks.url ?? target(r))}</Property>
        {r.companies ? <Property icon={<User />} label="Client"><Link href={r.events.path || `/clients/${r.companies.id}`} className="px-2 py-1.5 font-medium wrap-anywhere hover:underline">{r.companies.name}</Link></Property> : null}
        <Property icon={<Calendar />} label="Date">{plain(fmtDateTime(r.events.at))}</Property>
        <Property icon={<Hash />} label="Attempts">{plain(r.tries)}</Property>
        {r.state === "waiting" && r.tries ? <Property icon={<Refresh />} label="Next attempt">{plain(fmtDateTime(r.next_at))}</Property> : null}
      </div>
      <div className="mt-4">
        <Field icon={<Activity />} label="Data" aside={<CopyButton text={data} label="Copy data" />}>
          <pre className="max-h-72 overflow-auto rounded-md bg-hover px-3 py-2 font-mono text-[12px] whitespace-pre-wrap wrap-anywhere">{data}</pre>
        </Field>
      </div>
    </Modal>
  );
}
