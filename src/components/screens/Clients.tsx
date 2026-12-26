"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { boardPlacer, newRecord } from "../boardBits";
import { listSaver } from "../FieldColumns";
import { Building, CircleDashed, Coins, Dollar, Globe, ListIcon, MoreHorizontal, Plus, Trending, Upload, Users } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Menu } from "../RecordBits";
import { allRows, deleteRecords } from "../Records";
import { Badge, Button, CompanyLogo, ErrorNote, Loading, Page, Soft, useApp, useLoad } from "../ui";
import { deleteLater, useHidden } from "../Undo";
import { fromMinor } from "@/lib/books/money";
import type { FieldValue } from "@/lib/fieldTypes";
import { fmtMoney, fmtNum } from "@/lib/format";
import { NewField } from "./NewField";
import { pickForIncrease } from "./NewIncrease";
import { blank, hostOf, lastColumns, NewRecord, STATUSES, statusOf, useAddRows, useFields } from "./shared";

type Client = { id: string; name: string; domain: string | null; status: string; owner_id: string | null; fields: Record<string, unknown> | null; board_position: number | null; created_at: string; contacts: { count: number }[]; paid_total: number; billing: { monthly: number; currency: string; status: string } | null };

export function ClientsScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [field, setField] = useState(false);
  const list = useLoad(
    () => allRows<Client>((a, b) => sb.from("companies").select("id, name, domain, status, owner_id, fields, board_position, created_at, paid_total, contacts(count), billing(monthly, currency, status)").eq("workspace_id", ws.id).order("created_at").order("id").range(a, b)),
    `${ws.id}:clients`,
    `scr:${ws.id}:clients`,
  );
  const f = useFields("company");
  const save = listSaver<Client>(sb, "company", list);
  // What their billing brings in each month.
  const monthly = (c: Client) => (c.billing?.status === "active" ? Number(fromMinor(c.billing.monthly, c.billing.currency)) : 0);
  const add = useAddRows("company", "clients", list);
  const ends = f.attrs.some((a) => a.key === "contract_end");
  const v = useViews(sb, ws.id, "company", {
    presets: [
      { id: "board", name: "By status", config: { layout: "kanban", board: "status" } },
      ...(ends ? [{ id: "ending", name: "Contracts ending in 60 days", config: { filters: [{ key: "f:contract_end", op: "next_days" as const, value: "60" }], sort: { key: "f:contract_end", dir: "asc" as const } } }] : []),
    ],
  });
  const paid = (c: Client) => Number(fromMinor(c.paid_total, ws.currency));
  const site = (x: FieldValue) => (typeof x === "string" && x.trim() ? hostOf(x.trim()) : null);
  const columns: Column<Client>[] = [
    {
      key: "name",
      label: "Client",
      type: "text",
      first: true,
      icon: <Building size={13} />,
      fresh: { key: "name", edit: { type: "text" } },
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
      get: (c) => statusOf(c.status).label,
      render: (c) => <Badge tone={statusOf(c.status).tone}>{statusOf(c.status).label}</Badge>,
    },
    { key: "monthly", label: "Monthly", type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (c) => monthly(c) || null, render: (c) => (monthly(c) ? <span className="tabular-nums">{fmtMoney(monthly(c), ws.currency)}</span> : blank) },
    { key: "domain", label: "Website", type: "text", width: 210, icon: <Globe size={13} />, edit: { type: "text", value: (c) => c.domain, save: (c, x) => save(c, "domain", site(x), "row") }, fresh: { key: "domain", to: site }, get: (c) => c.domain, render: (c) => (c.domain ? <span className="wrap-anywhere text-muted"><Soft text={c.domain} /></span> : blank) },
    { key: "paid", label: "Total paid", type: "currency", currency: ws.currency, icon: <Coins size={13} />, hide: true, get: (c) => paid(c) || null, render: (c) => (paid(c) ? <span className="tabular-nums">{fmtMoney(paid(c), ws.currency)}</span> : blank) },
    { key: "people", label: "People", type: "number", icon: <Users size={13} />, hide: true, get: (c) => c.contacts[0]?.count ?? 0, render: (c) => <span className="tabular-nums">{fmtNum(c.contacts[0]?.count ?? 0)}</span> },
    ...lastColumns<Client>(f, save),
  ];
  const hidden = useHidden();
  const all = list.data?.filter((c) => !hidden.has(c.id)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const admin = ws.role !== "member";
  const increase = (ids: string[]) => {
    pickForIncrease(ids);
    router.push("/clients/increases/new");
  };
  const button = (
    <>
      <Menu
        label="Client actions"
        icon={<MoreHorizontal size={16} />}
        items={[
          ...(admin ? [{ label: "Increase prices", icon: <Trending size={14} />, onClick: () => increase([]) }] : []),
          { label: "Price increases", icon: <ListIcon size={14} />, onClick: () => router.push("/clients/increases") },
          ...(admin ? [{ label: "Move clients in", icon: <Upload size={14} />, onClick: () => router.push("/clients/moves/new") }] : []),
          { label: "Moved clients", icon: <ListIcon size={14} />, onClick: () => router.push("/clients/moves") },
        ]}
      />
      <Button onClick={() => setAdding(true)}>
        <Plus size={14} /> New client
      </Button>
    </>
  );
  return (
    <Page icon={<Building size={14} />} title="Clients" flush actions={button} toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="clients" />}>
      {list.error || f.error ? (
        <div className="p-4">
          <ErrorNote message={list.error || f.error} />
        </div>
      ) : null}
      {!all || !rows ? (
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
          actions={admin ? [{ label: "Increase prices", icon: <Trending size={15} />, run: increase }] : undefined}
          onAdd={add}
          onRename={(c, name) => save(c, "name", name, "row")}
          onCustomize={ws.role === "member" ? undefined : () => setField(true)}
          board={boardPlacer<Client>(sb, ws.id, "company", list)}
          laneTotal={(lane) => fmtMoney(lane.reduce((n, c) => n + monthly(c), 0), ws.currency)}
          onQuickCreate={(name) => newRecord(sb, ws.id, "company", { name })}
          onDelete={(ids) => deleteLater(`Deleted ${countOf(ids.length, "clients")}`, ids, () => deleteRecords(sb, "company", ids), list.reload)}
          deleteNote="Notes, tasks and quotes will also be deleted. People and deals will be kept."
        />
      )}
      {field ? <NewField kind="company" fields={f.attrs} onClose={() => setField(false)} onMade={() => { setField(false); f.reload(); }} /> : null}
      {adding ? <NewRecord type="company" onClose={() => setAdding(false)} onMade={(id) => router.push(`/clients/${id}`)} /> : null}
    </Page>
  );
}
