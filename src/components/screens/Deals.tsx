"use client";

import { useState } from "react";
import { useOpened } from "../useOpened";
import { boardPlacer, newRecord } from "../boardBits";
import { MENU_ROW } from "../CellPicker";
import { listSaver } from "../FieldColumns";
import { Calendar, ChevronRight, Dollar, Flag, Handshake, Plus, Settings } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { addPipeline, StageEditor, toneOfStage } from "../Pipelines";
import { allRows, deleteRecords, type RecordName } from "../Records";
import { Select } from "../Select";
import { Badge, Button, CompanyLogo, ErrorNote, Loading, Page, useApp, useLoad } from "../ui";
import { deleteLater, useHidden } from "../Undo";
import { fmtMoney } from "@/lib/format";
import { BUILT_IN_REQUIRED, loadPipelines, loadStages, pickPipeline } from "@/lib/pipelines";
import { RecordSheet } from "./RecordSheet";
import { NewField } from "./NewField";
import { blank, day, lastColumns, NewRecord, useAddRows, useClientColumn, useFields } from "./shared";

type Deal = { id: string; name: string; stage: string; monthly: number | null; amount: number | null; close_date: string | null; next_step: string | null; owner_id: string | null; fields: Record<string, unknown> | null; board_position: number | null; created_at: string; companies: RecordName | null };

export function DealsScreen() {
  const { sb, ws } = useApp();
  const [adding, setAdding] = useState(false);
  const [field, setField] = useState(false);
  const [openId, setOpenId] = useOpened();
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const pipelines = useLoad(() => loadPipelines(sb, ws.id), `${ws.id}:pipelines`, `scr:${ws.id}:pipelines`);
  const pipe = pickPipeline(pipelines.data, picked);
  const stages = useLoad(async () => (pipe ? loadStages(sb, pipe.id) : null), `stages:${pipe?.id}`, `scr:${ws.id}:stages:${pipe?.id}`);
  const list = useLoad(
    async () => (pipe ? allRows<Deal>((a, b) => sb.from("deals").select("id, name, stage, monthly, amount, close_date, next_step, owner_id, fields, board_position, created_at, companies(id, name)").eq("pipeline_id", pipe.id).order("created_at", { ascending: false }).order("id").range(a, b)) : null),
    `${ws.id}:deals:${pipe?.id}`,
    `scr:${ws.id}:deals:${pipe?.id}`,
  );
  const f = useFields("deal");
  const save = listSaver<Deal>(sb, "deal", list);
  const add = useAddRows("deal", "deals", list, { pipeline_id: pipe?.id });
  const client = useClientColumn(list, save);
  const admin = ws.role !== "member";
  const cols = stages.data ?? [];
  const nameOf = (key: string) => cols.find((s) => s.key === key)?.name ?? key;
  const v = useViews(sb, ws.id, "deal", { base: { calc: { monthly: "sum", amount: "sum" } }, presets: [{ id: "board", name: "Board", config: { layout: "kanban", board: "stage" } }], start: "board" });
  const money = (key: "monthly" | "amount", label: string): Column<Deal> => ({
    key,
    label,
    type: "currency",
    currency: ws.currency,
    icon: <Dollar size={13} />,
    edit: { type: "currency", config: { currency: ws.currency }, value: (d) => d[key], save: (d, x) => save(d, key, x, "row") },
    fresh: { key },
    get: (d) => d[key],
    render: (d) => (d[key] == null ? blank : <span className="tabular-nums">{fmtMoney(d[key], ws.currency)}{key === "monthly" ? "/mo" : ""}</span>),
  });
  const columns: Column<Deal>[] = [
    { key: "name", label: "Deal", type: "text", first: true, icon: <Handshake size={13} />, fresh: { key: "name", edit: { type: "text" } }, get: (d) => d.name, render: (d) => <span className="font-medium wrap-anywhere">{d.name}</span> },
    client,
    {
      key: "stage",
      label: "Stage",
      icon: <Flag size={13} />,
      type: "select",
      options: cols.map((s) => s.name),
      tones: Object.fromEntries(cols.map((s, i) => [s.name, toneOfStage(s, i)])),
      edit: { type: "select", options: cols.map((s) => s.name), value: (d) => nameOf(d.stage), save: (d, x) => save(d, "stage", cols.find((s) => s.name === x)?.key ?? null, "row") },
      fresh: { key: "stage", to: (x) => cols.find((s) => s.name === x)?.key ?? null },
      get: (d) => nameOf(d.stage),
      render: (d) => {
        const i = cols.findIndex((s) => s.key === d.stage);
        return <Badge tone={i < 0 ? "gray" : toneOfStage(cols[i]!, i)}>{nameOf(d.stage)}</Badge>;
      },
    },
    money("monthly", "Monthly fee"),
    money("amount", "One-time"),
    { key: "close", label: "Close date", type: "date", icon: <Calendar size={13} />, edit: { type: "date", value: (d) => d.close_date, save: (d, x) => save(d, "close_date", x, "row") }, fresh: { key: "close_date" }, get: (d) => d.close_date, render: (d) => day(d.close_date) ?? blank },
    { key: "next_step", label: "Next step", type: "text", hide: true, icon: <ChevronRight size={13} />, edit: { type: "text", value: (d) => d.next_step, save: (d, x) => save(d, "next_step", x, "row") }, fresh: { key: "next_step" }, get: (d) => d.next_step, render: (d) => (d.next_step ? <span className="wrap-anywhere">{d.next_step}</span> : blank) },
    ...lastColumns<Deal>(f, save),
  ];
  const hidden = useHidden();
  const live = stages.data ? (list.data?.filter((d) => !hidden.has(d.id)) ?? null) : null;
  // Newest first on the board. A sheet keeps the order rows were typed in.
  const all = (v.config.layout ?? "table") === "kanban" ? live : (live?.toReversed() ?? null);
  const rows = all ? applyView(all, columns, v.config) : null;
  const error = pipelines.error || stages.error || list.error || f.error;
  const button = (
    <Button onClick={() => setAdding(true)}>
      <Plus size={14} /> New deal
    </Button>
  );
  const item = `${MENU_ROW} hover:bg-hover`;
  return (
    <Page
      icon={<Handshake size={14} />}
      title="Deals"
      flush
      actions={
        <>
          {(pipelines.data?.length ?? 0) > 1 ? <Select className="w-44" ariaLabel="Pipeline" value={pipe?.id ?? ""} onChange={setPicked} options={pipelines.data!.map((p) => ({ value: p.id, label: p.name }))} /> : null}
          {button}
        </>
      }
      toolbar={
          <ViewBar
            columns={columns}
            v={v}
            base={all ?? undefined}
            count={rows?.length}
            noun="deals"
            extra={
              admin && pipe ? (
                <>
                  <button type="button" role="menuitem" onClick={() => setEditing(true)} className={item}>
                    <Settings size={14} className="text-faint" /> Edit stages
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={item}
                    onClick={async () => {
                      const id = await addPipeline(sb, ws.id, "deal", pipelines.data?.length ?? 1);
                      if (!id) return;
                      setPicked(id);
                      pipelines.reload();
                    }}
                  >
                    <Plus size={14} className="text-faint" /> New pipeline
                  </button>
                </>
              ) : undefined
            }
          />
      }
    >
      {error ? (
        <div className="p-4">
          <ErrorNote message={error} />
        </div>
      ) : null}
      {!all || !rows ? (
        error ? null : <Loading shape="table" />
      ) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="deals"
          openId={openId}
          onOpen={(d) => setOpenId(d.id)}
          onNew={() => setAdding(true)}
          onAdd={add}
          onRename={(d, name) => save(d, "name", name, "row")}
          onCustomize={admin ? () => setField(true) : undefined}
          card={{
            covers: ["client", "monthly", "amount"],
            // Most agencies sell the same retainer to everyone, so the client leads and the deal's name comes second.
            draw: (d) => (
              <>
                <span className="flex items-start gap-2">
                  <CompanyLogo name={d.companies?.name ?? d.name} size={20} />
                  <span className="min-w-0 flex-1 text-[13px] leading-5 font-medium wrap-anywhere">{d.companies?.name ?? d.name}</span>
                </span>
                {d.companies && d.companies.name !== d.name ? <span className="mt-1 block text-[13px] wrap-anywhere text-muted">{d.name}</span> : null}
                {d.monthly != null || d.amount != null ? (
                  <span className="mt-2 flex flex-wrap items-baseline gap-x-2 tabular-nums">
                    {d.monthly != null ? <span className="text-[13px] font-medium">{fmtMoney(d.monthly, ws.currency)}/mo</span> : null}
                    {d.amount != null ? <span className="text-[12px] text-muted">{fmtMoney(d.amount, ws.currency)} one-time</span> : null}
                  </span>
                ) : null}
              </>
            ),
          }}
          board={boardPlacer<Deal>(sb, ws.id, "deal", list)}
          laneTotal={(lane) => {
            const sum = lane.reduce((n, d) => n + (d.monthly ?? 0), 0);
            return sum ? `${fmtMoney(sum, ws.currency)}/mo` : null;
          }}
          onQuickCreate={(name) => newRecord(sb, ws.id, "deal", { name, pipeline_id: pipe!.id })}
          onDelete={(ids) => deleteLater(`Deleted ${countOf(ids.length, "deals")}`, ids, () => deleteRecords(sb, "deal", ids), list.reload)}
        />
      )}
      {field ? <NewField kind="deal" fields={f.attrs} onClose={() => setField(false)} onMade={() => { setField(false); f.reload(); }} /> : null}
      {adding ? <NewRecord type="deal" pipelineId={pipe?.id} onClose={() => setAdding(false)} onMade={() => { setAdding(false); list.reload(); }} /> : null}
      {openId ? <RecordSheet key={openId} type="deal" id={openId} onClose={() => setOpenId(null)} onChanged={list.reload} /> : null}
      {editing && pipe ? (
        <StageEditor
          sb={sb}
          object="deal"
          pipeline={pipe}
          stages={cols}
          counts={(all ?? []).reduce<Record<string, number>>((n, d) => ({ ...n, [d.stage]: (n[d.stage] ?? 0) + 1 }), {})}
          fields={[...BUILT_IN_REQUIRED, ...f.attrs.map((a) => ({ key: a.key, label: a.label }))]}
          noun="deals"
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            pipelines.reload();
            stages.reload();
            list.reload();
          }}
        />
      ) : null}
    </Page>
  );
}
