"use client";

// The stage editor every pipeline shares (196, docs/bigin-stages.md): deals, and custom objects' team
// pipelines. Rename, reorder, add and remove stages, set each stage's win chance, and pick the fields a record needs
// before it enters a stage. Removing a stage or a pipeline moves its records in the database (pipeline_stage_remove,
// pipeline_remove), so their history and timeline show the move.

import { useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ChoiceMenu } from "./CellPicker";
import { askConfirm, askText } from "./Dialogs";
import { ArrowDownLeft, ArrowUpRight, Plus, Trash } from "./Icons";
import { Sheet } from "./Overlay";
import { Badge, Button, Dot, IconButton, inputClass, must, Panel, type Tone } from "./ui";
import { countOf } from "./ListTools";
import { notify } from "./Undo";
import { plainError, withRetry } from "@/lib/retry";
import { clampChance, DEAL_STAGES, freeKey, MAX_REQUIRED, PIPELINE_NAME_MAX, STAGE_NAME_MAX, type PipelineRow, type StageRow } from "@/lib/pipelines";

// Open stages take these hues in turn, so each column of the board reads at a glance.
const OPEN_TONES: Tone[] = ["sky", "violet", "amber", "pink", "turquoise", "yellow"];
const KIND_TONE: Record<"won" | "lost", Tone> = { won: "green", lost: "red" };
/** A stage's color: won green, lost red, open stages in turn. */
export const toneOfStage = (s: Pick<StageRow, "kind">, i: number): Tone => (s.kind === "open" ? OPEN_TONES[i % OPEN_TONES.length]! : KIND_TONE[s.kind]);

/**
 * Asks for a name and adds a pipeline to the object, with its starting stages. Returns the new pipeline's id, or null
 * when nothing was added (the person cancelled, or the save failed and one line with Retry shows).
 */
export async function addPipeline(sb: SupabaseClient, wsId: string, object: string, position: number, named?: string): Promise<string | null> {
  const name = named ?? (await askText("Pipeline name"));
  if (!name?.trim()) return null;
  const res = await withRetry(() => sb.from("pipelines").insert({ workspace_id: wsId, name: name.trim().slice(0, PIPELINE_NAME_MAX), position, object, is_default: position === 0 }).select("id").single());
  if (res.error) {
    notify(plainError(res.error.message, "Couldn't add the pipeline"), { label: "Retry", run: () => void addPipeline(sb, wsId, object, position, name) });
    return null;
  }
  const id = res.data.id as string;
  const made = await withRetry(() => sb.from("pipeline_stages").insert(DEAL_STAGES.map(({ key, name: n, position: p, probability, kind }) => ({ pipeline_id: id, key, name: n, position: p, probability, kind }))));
  if (made.error) notify(plainError(made.error.message, "Couldn't add the stages"), { label: "Retry", run: () => void withRetry(() => sb.from("pipeline_stages").insert(DEAL_STAGES.map(({ key, name: n, position: p, probability, kind }) => ({ pipeline_id: id, key, name: n, position: p, probability, kind })))) });
  return id;
}

type Props = {
  sb: SupabaseClient;
  /** 'deal' for deals, else a custom object's key. */
  object: string;
  pipeline: PipelineRow;
  stages: StageRow[];
  /** How many records sit in each stage, by key, to ask before they move. */
  counts: Record<string, number>;
  /** The fields a stage can ask for. */
  fields: { key: string; label: string }[];
  /** The records in words, plural: "deals", "orders". */
  noun: string;
  /** Opportunities keep a win chance per stage. */
  chance?: boolean;
  onClose: () => void;
  onSaved: () => void;
};

/** Rename, reorder, add and remove stages, set win chances and the fields each stage needs. Won and Lost stay. */
export function StageEditor({ sb, object, pipeline, stages, counts, fields, noun, chance = object === "deal", onClose, onSaved }: Props) {
  const [name, setName] = useState(pipeline.name);
  const [rows, setRows] = useState<StageRow[]>(stages.filter((s) => s.id).map((s) => ({ ...s, required: s.required ?? [] })));
  const [busy, setBusy] = useState(false);
  const openRows = rows.filter((r) => r.kind === "open");
  const closed = rows.filter((r) => r.kind !== "open");
  const edit = (key: string, patch: Partial<StageRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (key: string, by: -1 | 1) => {
    const i = openRows.findIndex((r) => r.key === key);
    const j = i + by;
    if (j < 0 || j >= openRows.length) return;
    const order = openRows.map((_, x) => x);
    order[i] = j;
    order[j] = i;
    setRows([...order.map((x) => openRows[x]!), ...closed]);
  };
  const labelOf = (key: string) => fields.find((f) => f.key === key)?.label ?? key;

  async function save(confirmed = false) {
    if (busy) return;
    const ordered = [...openRows, ...closed].map((r, i) => ({ ...r, position: i }));
    const keep = new Set(ordered.map((r) => r.key));
    const removed = stages.filter((s) => s.id && !keep.has(s.key));
    const first = ordered.find((r) => r.kind === "open");
    // Removing a stage moves its records to the first stage: ask before they move.
    const moving = removed.reduce((n, s) => n + (counts[s.key] ?? 0), 0);
    if (moving && first && !confirmed && !(await askConfirm(`Move ${countOf(moving, noun)} to ${first.name.trim() || first.key}?`, { ok: "Move", danger: true }))) return;
    setBusy(true);
    try {
      // The stages first, so the first stage exists before records move into it; then each removal moves its records.
      const upsert = ordered.map((r) => ({ pipeline_id: pipeline.id, key: r.key, name: r.name.trim().slice(0, STAGE_NAME_MAX) || r.key, position: r.position, probability: clampChance(r.probability), kind: r.kind, required: (r.required ?? []).slice(0, MAX_REQUIRED) }));
      must(await withRetry(() => sb.from("pipeline_stages").upsert(upsert, { onConflict: "pipeline_id,key" })));
      await removed.reduce(async (before, s) => {
        await before;
        must(await withRetry(() => sb.rpc("pipeline_stage_remove", { p_pipeline: pipeline.id, p_key: s.key, p_to: first?.key ?? null })));
      }, Promise.resolve());
      if (name.trim() && name.trim() !== pipeline.name) must(await withRetry(() => sb.from("pipelines").update({ name: name.trim().slice(0, PIPELINE_NAME_MAX) }).eq("id", pipeline.id)));
      onSaved();
    } catch (e) {
      // The sheet stays open with the changes, and Retry sends them again.
      notify(plainError(e, "Couldn't save the stages"), { label: "Retry", run: () => void save(true) });
    } finally {
      setBusy(false);
    }
  }

  async function removePipeline(confirmed = false) {
    if ((object === "deal" && pipeline.is_default) || busy) return;
    const body = object === "deal" ? "Its deals move to your main pipeline." : `Its ${noun} move to another pipeline, or keep no stage.`;
    if (!confirmed && !(await askConfirm(`Delete “${pipeline.name}”?`, { body, ok: "Delete", danger: true }))) return;
    setBusy(true);
    try {
      must(await withRetry(() => sb.rpc("pipeline_remove", { p_pipeline: pipeline.id })));
      onSaved();
    } catch (e) {
      notify(plainError(e, "Couldn't delete the pipeline"), { label: "Retry", run: () => void removePipeline(true) });
    } finally {
      setBusy(false);
    }
  }

  const chanceCell = (r: StageRow) =>
    r.kind === "open" ? (
      <label className="flex items-center gap-1">
        <input type="number" min={0} max={100} value={r.probability} onChange={(e) => edit(r.key, { probability: Number(e.target.value) })} className={`${inputClass} num !w-16 !px-2`} aria-label="Win chance" />
        <span className="text-muted">%</span>
      </label>
    ) : (
      <span className="num text-[13px] text-muted">{r.probability}%</span>
    );
  const cols = chance ? "grid-cols-[minmax(0,1fr)_88px_88px]" : "grid-cols-[minmax(0,1fr)_88px]";
  return (
    <Sheet open over label="Stages" title="Stages" onClose={onClose}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <label className="block">
          <span className="mb-1 block text-[12px] font-medium">Pipeline</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} aria-label="Pipeline name" />
        </label>
        <Panel>
          <div className={`grid ${cols} gap-2 border-b border-line px-3 py-2 text-[12px] font-medium`}>
            <span>Stage</span>
            {chance ? <span>Win chance</span> : null}
            <span />
          </div>
          {[...openRows, ...closed].map((r, i) => (
            <div key={r.key} className="border-b border-line px-3 py-2 last:border-0">
              <div className={`grid ${cols} items-center gap-2`}>
                <div className="flex min-w-0 items-center gap-2">
                  <Dot tone={toneOfStage(r, i)} />
                  <input value={r.name} onChange={(e) => edit(r.key, { name: e.target.value })} className={`${inputClass} min-w-0 flex-1`} aria-label="Stage name" />
                </div>
                {chance ? chanceCell(r) : null}
                <div className="flex items-center justify-end gap-0.5">
                  {r.kind === "open" ? (
                    <>
                      <IconButton label="Move up" className="size-7" disabled={openRows[0]?.key === r.key} onClick={() => move(r.key, -1)}>
                        <ArrowUpRight size={13} className="-rotate-45" />
                      </IconButton>
                      <IconButton label="Move down" className="size-7" disabled={openRows.at(-1)?.key === r.key} onClick={() => move(r.key, 1)}>
                        <ArrowDownLeft size={13} className="-rotate-45" />
                      </IconButton>
                      <IconButton label="Delete stage" align="end" className="size-7 hover:!text-danger" disabled={openRows.length <= 1} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                        <Trash size={13} />
                      </IconButton>
                    </>
                  ) : null}
                </div>
              </div>
              <RequiredPicker fields={fields} picked={r.required ?? []} labelOf={labelOf} onChange={(required) => edit(r.key, { required })} />
            </div>
          ))}
        </Panel>
        <Button
          variant="ghost"
          className="h-8"
          onClick={() => {
            const n = openRows.length + 1;
            const key = freeKey(`stage ${n}`, rows.map((r) => r.key));
            setRows([...openRows, { key, name: `Stage ${n}`, position: n, probability: 0, kind: "open", required: [] }, ...closed]);
          }}
        >
          <Plus size={13} /> Add stage
        </Button>
      </div>
      <div className="flex items-center gap-2 border-t border-line bg-canvas p-3">
        {object !== "deal" || !pipeline.is_default ? (
          <IconButton label="Delete pipeline" tip="top" align="start" disabled={busy} onClick={() => void removePipeline()} className="hover:!text-danger">
            <Trash size={15} />
          </IconButton>
        ) : null}
        <Button busy={busy} className="ml-auto h-8" onClick={() => void save()}>
          Save
        </Button>
      </div>
    </Sheet>
  );
}

/** The fields a stage needs, as tags; the button opens a list to tick them (up to MAX_REQUIRED). */
function RequiredPicker({ fields, picked, labelOf, onChange }: { fields: { key: string; label: string }[]; picked: string[]; labelOf: (key: string) => string; onChange: (keys: string[]) => void }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const choices = fields.map((f) => ({ value: f.key, label: f.label, look: <span className="min-w-0 wrap-anywhere">{f.label}</span> }));
  return (
    <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1 pl-5">
      {picked.map((k) => (
        <Badge key={k}>{labelOf(k)}</Badge>
      ))}
      <button ref={anchor} type="button" onClick={() => setOpen(true)} className="inline-flex min-h-6 items-center gap-1 rounded-round px-2 text-[12px] text-muted hover:bg-hover hover:text-ink">
        <Plus size={11} /> {picked.length ? "Fields" : "Required fields"}
      </button>
      {open ? (
        <ChoiceMenu
          anchor={anchor}
          label="Required fields"
          choices={choices}
          picked={picked}
          multi
          placeholder="Find a field"
          onPick={(k) => onChange(picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k].slice(0, MAX_REQUIRED))}
          onClear={() => onChange([])}
          onClose={() => setOpen(false)}
          onTab={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}
