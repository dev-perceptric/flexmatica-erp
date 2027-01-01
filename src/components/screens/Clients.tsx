"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { boardPlacer, newRecord } from "../boardBits";
import { listSaver } from "../FieldColumns";
import { Archive, Building, CircleDashed, Coins, Dollar, Globe, ListIcon, MoreHorizontal, Plus, Trending, Undo, Upload, Users } from "../Icons";
import { applyView, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { Menu } from "../RecordBits";
import { allRows } from "../Records";
import { Badge, Button, CompanyLogo, ErrorNote, Loading, Page, Soft, useApp, useLoad } from "../ui";
import { useHidden } from "../Undo";
import { fromMinor } from "@/lib/books/money";
import { fmtMoney, fmtNum } from "@/lib/format";
import { todayIn } from "@/lib/quotes";
import { cleanSite } from "@/lib/site";
import { NewField } from "./NewField";
import { pickForIncrease } from "./NewIncrease";
import { blank, lastColumns, NewRecord, STATUSES, statusOf, useAddRows, useAskTwins, useClientCare, useFields } from "./shared";

type Client = { id: string; name: string; domain: string | null; status: string; owner_id: string | null; fields: Record<string, unknown> | null; board_position: number | null; created_at: string; archived_at: string | null; contacts: { count: number }[]; paid_total: number; billing: { monthly: number; net: number | null; paid_to: string | null; currency: string; status: string } | null };

export function ClientsScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [field, setField] = useState(false);
  const [archived, setArchived] = useState(false);
  const list = useLoad(
    () => allRows<Client>((a, b) => sb.from("companies").select("id, name, domain, status, owner_id, fields, board_position, created_at, archived_at, paid_total, contacts(count), billing(monthly, net, paid_to, currency, status)").eq("workspace_id", ws.id).order("created_at").order("id").range(a, b)),
    `${ws.id}:clients`,
    `scr:${ws.id}:clients`,
  );
  const f = useFields("company");
  const save = listSaver<Client>(sb, "company", list);
  // What their billing brings in each month, before tax. One that ended counts until the end of what was paid.
  const today = todayIn(ws.timezone);
  const monthly = (c: Client) => (c.billing?.status === "active" || (c.billing?.status === "ended" && c.billing.paid_to && c.billing.paid_to >= today) ? Number(fromMinor(c.billing.net ?? c.billing.monthly, c.billing.currency)) : 0);
  const add = useAddRows("company", "clients", list);
  const askTwins = useAskTwins();
  const care = useClientCare(list.reload);
  const some = (ids: string[]) => (list.data ?? []).filter((c) => ids.includes(c.id));
  const ends = f.attrs.some((a) => a.key === "contract_end");
  const v = useViews(sb, ws.id, "company", {
    presets: [
      { id: "board", name: "By status", config: { layout: "kanban", board: "status" } },
      ...(ends ? [{ id: "ending", name: "Contracts ending in 60 days", config: { filters: [{ key: "f:contract_end", op: "next_days" as const, value: "60" }], sort: { key: "f:contract_end", dir: "asc" as const } } }] : []),
    ],
  });
  const paid = (c: Client) => Number(fromMinor(c.paid_total, ws.currency));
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
    { key: "monthly", label: "Monthly revenue", width: 180, type: "currency", currency: ws.currency, icon: <Dollar size={13} />, get: (c) => monthly(c) || null, render: (c) => (monthly(c) ? <span className="tabular-nums">{fmtMoney(monthly(c), ws.currency)}</span> : blank) },
    { key: "domain", label: "Website", type: "text", width: 210, icon: <Globe size={13} />, edit: { type: "text", read: cleanSite, value: (c) => c.domain, save: (c, x) => save(c, "domain", x, "row") }, fresh: { key: "domain" }, get: (c) => c.domain, render: (c) => (c.domain ? <span className="wrap-anywhere text-muted"><Soft text={c.domain} /></span> : blank) },
    { key: "paid", label: "Total paid", type: "currency", currency: ws.currency, icon: <Coins size={13} />, hide: true, get: (c) => paid(c) || null, render: (c) => (paid(c) ? <span className="tabular-nums">{fmtMoney(paid(c), ws.currency)}</span> : blank) },
    { key: "people", label: "People", type: "number", icon: <Users size={13} />, hide: true, get: (c) => c.contacts[0]?.count ?? 0, render: (c) => <span className="tabular-nums">{fmtNum(c.contacts[0]?.count ?? 0)}</span> },
    ...lastColumns<Client>(f, save),
  ];
  const hidden = useHidden();
  const all = list.data?.filter((c) => !hidden.has(c.id) && Boolean(c.archived_at) === archived) ?? null;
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
          { label: "Archived clients", icon: <Archive size={14} />, onClick: () => setArchived(true) },
        ]}
      />
      <Button onClick={() => setAdding(true)}>
        <Plus size={14} /> New client
      </Button>
    </>
  );
  return (
    <Page icon={<Building size={14} />} title={archived ? "Archived clients" : "Clients"} back={archived ? { label: "Clients", onClick: () => setArchived(false) } : undefined} flush actions={archived ? undefined : button} toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="clients" />}>
      {list.error || f.error ? (
        <div className="p-4">
          <ErrorNote message={list.error || f.error} />
        </div>
      ) : null}
      {!all || !rows ? (
        list.error ? null : <Loading shape="table" />
      ) : (
        <ListTable
          key={archived ? "archived" : "clients"}
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="clients"
          onOpen={(c) => router.push(`/clients/${c.id}`)}
          onNew={archived ? undefined : () => setAdding(true)}
          actions={
            archived
              ? [{ label: "Restore", icon: <Undo size={15} />, run: (ids) => care.archive(some(ids), false) }]
              : [...(admin ? [{ label: "Increase prices", icon: <Trending size={15} />, run: increase }] : []), { label: "Archive", icon: <Archive size={15} />, run: (ids: string[]) => care.archive(some(ids)) }]
          }
          onAdd={archived ? undefined : add}
          onRename={(c, name) => save(c, "name", name, "row")}
          onCustomize={ws.role === "member" ? undefined : () => setField(true)}
          board={boardPlacer<Client>(sb, ws.id, "company", list)}
          laneTotal={(lane) => fmtMoney(lane.reduce((n, c) => n + monthly(c), 0), ws.currency)}
          onQuickCreate={archived ? undefined : async (name) => ((await askTwins([{ name }])).size ? undefined : newRecord(sb, ws.id, "company", { name }))}
          onDelete={(ids) => care.remove(some(ids)).then(() => {})}
          deleteNote="Notes, tasks and quotes will also be deleted. People and deals will be kept."
        />
      )}
      {field ? <NewField kind="company" fields={f.attrs} onClose={() => setField(false)} onMade={() => { setField(false); f.reload(); }} /> : null}
      {adding ? <NewRecord type="company" onClose={() => setAdding(false)} onMade={(id) => router.push(`/clients/${id}`)} /> : null}
    </Page>
  );
}
