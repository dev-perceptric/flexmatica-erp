"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileIcon, Plus } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, type RecordName } from "../Records";
import { Button, Empty, ErrorNote, Loading, Page, useApp, useLoad } from "../ui";
import { deleteLater, useHidden } from "../Undo";
import { todayIn } from "@/lib/quotes";
import { NewQuote } from "./quoteBits";
import { dateColumn, moneyColumn, statusColumn, type Sale } from "./saleColumns";
import { clientColumn } from "./shared";

type Row = Sale & { number: number; title: string; created_at: string; sent_at: string | null; companies: RecordName | null };

export function QuotesScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const list = useLoad(
    () => allRows<Row>((a, b) => sb.from("quotes").select("id, number, title, status, lines, tax_bp, expires_on, currency, created_at, sent_at, paid_at, companies(id, name)").eq("workspace_id", ws.id).order("number", { ascending: false }).range(a, b)),
    `${ws.id}:quotes`,
    `scr:${ws.id}:quotes`,
  );
  const v = useViews(sb, ws.id, "quote");
  const today = todayIn(ws.timezone);
  const open = (id: string) => router.push(`/quotes/${id}`);
  const columns: Column<Row>[] = [
    {
      key: "title",
      label: "Quote",
      type: "text",
      first: true,
      icon: <FileIcon size={13} />,
      get: (q) => `${q.number} ${q.title}`,
      render: (q) => (
        <span className="flex gap-2">
          <span className="text-muted tabular-nums">{q.number}</span>
          <span className={`min-w-0 wrap-anywhere ${q.title ? "font-medium" : "text-faint"}`}>{q.title || "Untitled"}</span>
        </span>
      ),
    },
    clientColumn<Row>(),
    statusColumn<Row>(today),
    moneyColumn<Row>("month", "Monthly", ws.currency),
    moneyColumn<Row>("once", "One-time", ws.currency),
    dateColumn<Row>("sent", "Sent", (q) => q.sent_at),
    dateColumn<Row>("expires", "Expiry", (q) => q.expires_on),
    dateColumn<Row>("created", "Created", (q) => q.created_at, { hide: true }),
  ];
  const hidden = useHidden();
  const all = list.data?.filter((q) => !hidden.has(q.id)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const add = (
    <Button onClick={() => setAdding(true)}>
      <Plus size={14} /> New quote
    </Button>
  );
  const none = all?.length === 0;
  return (
    <Page icon={<FileIcon size={14} />} title="Quotes" flush actions={none ? null : add} toolbar={none ? undefined : <ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="quotes" />}>
      {list.error ? (
        <div className="p-4">
          <ErrorNote message={list.error} />
        </div>
      ) : null}
      {none ? (
        <Empty figure="loupe" title="No quotes yet" action={add} />
      ) : !all || !rows ? (
        list.error ? null : <Loading shape="table" />
      ) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="quotes"
          onOpen={(q) => open(q.id)}
          onNew={() => setAdding(true)}
          onDelete={(ids) =>
            deleteLater(`Deleted ${countOf(ids.length, "quotes")}`, ids, async () => {
              const { data, error } = await sb.from("quotes").delete().in("id", ids).select("id");
              if (error) throw new Error(error.message);
              if (data.length < ids.length) throw new Error("Only drafts can be deleted");
            }, list.reload)
          }
        />
      )}
      {adding ? <NewQuote onClose={() => setAdding(false)} onMade={open} /> : null}
    </Page>
  );
}
