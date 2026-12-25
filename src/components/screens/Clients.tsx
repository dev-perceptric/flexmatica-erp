"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { boardPlacer, newRecord } from "../boardBits";
import { listSaver } from "../FieldColumns";
import { Building, CircleDashed, Dollar, Globe, Plus, Users } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, deleteRecords } from "../Records";
import { Badge, Button, CompanyLogo, Empty, ErrorNote, Loading, Page, useApp, useLoad } from "../ui";
import { deleteLater, useHidden } from "../Undo";
import { fmtMoney, fmtNum } from "@/lib/format";
import { blank, lastColumns, NewRecord, STATUSES, statusOf, useFields } from "./shared";

type Client = { id: string; name: string; domain: string | null; status: string; owner_id: string | null; fields: Record<string, unknown> | null; board_position: number | null; created_at: string; contacts: { count: number }[]; deals: { monthly: number | null; pipeline_stages: { kind: string } }[] };

export function ClientsScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const list = useLoad(
    () => allRows<Client>((a, b) => sb.from("companies").select("id, name, domain, status, owner_id, fields, board_position, created_at, contacts(count), deals(monthly, pipeline_stages(kind))").eq("workspace_id", ws.id).order("created_at", { ascending: false }).order("id").range(a, b)),
    `${ws.id}:clients`,
    `scr:${ws.id}:clients`,
  );
  const f = useFields("company");
  const save = listSaver<Client>(sb, "company", list);
  // What signed deals bring in each month.
  const monthly = (c: Client) => c.deals.reduce((sum, d) => sum + (d.pipeline_stages.kind === "won" ? (d.monthly ?? 0) : 0), 0);
  const v = useViews(sb, ws.id, "company", { presets: [{ id: "board", name: "By status", config: { layout: "kanban", board: "status" } }] });
  const columns: Column<Client>[] = [
    {
      key: "name",
      label: "Client",
      type: "text",
      first: true,
      icon: <Building size={13} />,
      get: (c) => c.name,
      render: (c) => (
        <span className="flex items-center gap-2 font-medium">
          <CompanyLogo name={c.name} size={16} />
          <span className="min-w-0 wrap-anywhere">{c.name}</span>
        </span>
      ),
    },
    {
      key: "status",
      label: "Status",
      icon: <CircleDashed size={13} />,
      type: "select",
      options: STATUSES.map((s) => s.label),
      tones: Object.fromEntries(STATUSES.map((s) => [s.label, s.tone])),
      edit: { type: "select", options: STATUSES.map((s) => s.label), value: (c) => statusOf(c.status).label, save: (c, x) => save(c, "status", STATUSES.find((s) => s.label === x)?.value ?? null, "row") },
      get: (c) => statusOf(c.status).label,
      render: (c) => <Badge tone={statusOf(c.status).tone}>{statusOf(c.status).label}</Badge>,
    },
    { key: "monthly", label: "Monthly", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (c) => monthly(c) || null, render: (c) => (monthly(c) ? <span className="tabular-nums">{fmtMoney(monthly(c), ws.currency)}</span> : blank) },
    { key: "domain", label: "Website", type: "text", icon: <Globe size={13} />, edit: { type: "text", value: (c) => c.domain, save: (c, x) => save(c, "domain", x, "row") }, get: (c) => c.domain, render: (c) => (c.domain ? <span className="wrap-anywhere text-muted">{c.domain}</span> : blank) },
    { key: "people", label: "People", type: "number", icon: <Users size={13} />, hide: true, get: (c) => c.contacts[0]?.count ?? 0, render: (c) => <span className="tabular-nums">{fmtNum(c.contacts[0]?.count ?? 0)}</span> },
    ...lastColumns<Client>(f, save),
  ];
  const hidden = useHidden();
  const all = list.data?.filter((c) => !hidden.has(c.id)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const add = (
    <Button onClick={() => setAdding(true)}>
      <Plus size={14} /> New client
    </Button>
  );
  const none = all?.length === 0;
  return (
    <Page icon={<Building size={14} />} title="Clients" flush actions={none ? null : add} toolbar={none ? undefined : <ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="clients" />}>
      {list.error || f.error ? (
        <div className="p-4">
          <ErrorNote message={list.error || f.error} />
        </div>
      ) : null}
      {none ? (
        <Empty figure="drawer" title="No clients yet" action={add} />
      ) : !all || !rows ? (
        list.error ? null : <Loading shape="table" />
      ) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="clients"
          onOpen={(c) => router.push(`/clients/${c.id}`)}
          onNew={() => setAdding(true)}
          board={boardPlacer<Client>(sb, ws.id, "company", list)}
          laneTotal={(lane) => fmtMoney(lane.reduce((n, c) => n + monthly(c), 0), ws.currency)}
          onQuickCreate={(name) => newRecord(sb, ws.id, "company", { name })}
          onDelete={(ids) => deleteLater(`Deleted ${countOf(ids.length, "clients")}`, ids, () => deleteRecords(sb, "company", ids), list.reload)}
          deleteNote="Notes, tasks and quotes will also be deleted. People and deals will be kept."
        />
      )}
      {adding ? <NewRecord type="company" onClose={() => setAdding(false)} onMade={(id) => router.push(`/clients/${id}`)} /> : null}
    </Page>
  );
}
