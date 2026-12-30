// Pipelines for deals and for custom objects (196, docs/bigin-stages.md). A pipeline belongs to one object:
// 'deal' for deals, or a custom object's key. Its stages carry a kind (open, won, lost), an optional win chance
// and the fields a record needs before it enters the stage (`required`). The database enforces all of it; these are
// the shared shapes, loaders and words.

import type { SupabaseClient } from "@supabase/supabase-js";

export type PipelineRow = { id: string; name: string; is_default: boolean; position?: number; object?: string };
export type StageKind = "open" | "won" | "lost";
export type StageRow = { id?: string; key: string; name: string; position: number; probability: number; kind: StageKind; required?: string[] };

/** The most fields one stage can ask for (pipeline_stages_required_check in 196). */
export const MAX_REQUIRED = 30;
/** The longest stage and pipeline names. */
export const STAGE_NAME_MAX = 60;
export const PIPELINE_NAME_MAX = 80;
/** The longest stage key. */
const KEY_MAX = 40;
/** A win chance stays between these (pipeline_stages in 014). */
const CHANCE_MIN = 0;
const CHANCE_MAX = 100;

/** Stages in order: each one's position is its place in the list. */
const inOrder = (list: Omit<StageRow, "position">[]): StageRow[] => list.map((s, position) => ({ ...s, position }));

/** The stages a new pipeline starts with, the same as ensure_default_pipeline in the database. */
export const DEAL_STAGES: StageRow[] = inOrder([
  { key: "lead", name: "Lead", probability: 10, kind: "open" },
  { key: "proposal", name: "Proposal sent", probability: 50, kind: "open" },
  { key: "won", name: "Signed", probability: CHANCE_MAX, kind: "won" },
  { key: "lost", name: "Lost", probability: CHANCE_MIN, kind: "lost" },
]);

/** The built-in fields a stage can ask for. The team's own fields come after them. */
export const BUILT_IN_REQUIRED = [
  { key: "monthly", label: "Monthly fee" },
  { key: "amount", label: "One-time" },
  { key: "close_date", label: "Close date" },
  { key: "next_step", label: "Next step" },
  { key: "owner_id", label: "Owner" },
  { key: "company_id", label: "Client" },
];

/** A stage's key from its name: "Sent to client" becomes "sent_to_client". */
export function stageKey(name: string): string {
  // Runs of anything but lowercase letters and digits: matches " " and "&" in "Ready & sent", leaves "ready" alone.
  // https://regex101.com/?regex=%5B%5Ea-z0-9%5D%2B&testString=ready%20%26%20sent
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return words.join("_").slice(0, KEY_MAX) || "stage";
}

/** A free key for a new stage, next to the keys already taken. */
export function freeKey(name: string, taken: string[]): string {
  const base = stageKey(name);
  const used = new Set(taken);
  const tries = Array.from({ length: taken.length + 1 }, (_, i) => (i ? `${base.slice(0, KEY_MAX - String(i).length - 1)}_${i}` : base));
  return tries.find((k) => !used.has(k)) ?? `${base}_${taken.length + 1}`;
}

/** A win chance as a whole number between 0 and 100. */
export const clampChance = (n: number) => Math.max(CHANCE_MIN, Math.min(CHANCE_MAX, Math.round(Number.isFinite(n) ? n : 0)));

/** True for an error that tells the person what to fill: a stage rule, a required field. Trying again won't help. */
export function isRuleError(message: string): boolean {
  // A stage rule (196): accepts "Fill Amount and Close date to move to Proposal"; refuses "Fill in the form".
  // https://regex101.com/?regex=%5EFill%20.%2B%20to%20move%20to%20.%2B%24&testString=Fill%20Amount%20to%20move%20to%20Proposal
  const rule = /^Fill .+ to move to .+$/;
  // A required field (045): accepts "Region is required"; refuses "A name is required here".
  // https://regex101.com/?regex=%5E%5B%5E%5Cn%5D%2B%20is%20required%24&testString=Region%20is%20required
  const required = /^[^\n]+ is required$/;
  // A task or project outside its limits (035).
  const limit = /^(The due date is before the start date|An estimate is between .+)$/;
  const m = message.trim();
  return rule.test(m) || required.test(m) || limit.test(m);
}

/** The workspace's pipelines, in order. */
export async function loadPipelines(sb: SupabaseClient, wsId: string): Promise<PipelineRow[]> {
  const res = await sb.from("pipelines").select("id, name, is_default, position").eq("workspace_id", wsId).order("position").order("created_at");
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? []) as PipelineRow[];
}

/** A pipeline's stages in order. */
export async function loadStages(sb: SupabaseClient, pipelineId: string): Promise<StageRow[]> {
  const res = await sb.from("pipeline_stages").select("id, key, name, position, probability, kind, required").eq("pipeline_id", pipelineId).order("position");
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? []) as StageRow[];
}

/** The pipeline a list shows: the picked one, else the default, else the first. */
export const pickPipeline = (pipes: PipelineRow[] | null | undefined, picked: string | null) => pipes?.find((p) => p.id === picked) ?? pipes?.find((p) => p.is_default) ?? pipes?.[0] ?? null;

/** "Amount, Close date and Owner": a stage's rule in words, for a tag or a tooltip. */
export function requiredWords(keys: string[], label: (key: string) => string): string {
  const names = keys.map(label);
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
