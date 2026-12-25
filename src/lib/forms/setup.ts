import type { SupabaseClient } from "@supabase/supabase-js";
import { plainError } from "../retry.ts";
import { slugOf, type Form } from "./schema.ts";
import { LEAD, QUESTIONNAIRE } from "./templates.ts";

type Ws = { id: string; name: string };
/** Ends an address that's already someone else's. */
const more = () => Math.random().toString(36).slice(2, 7);

/** The two forms every agency starts with. The database makes them once, so one that's deleted stays deleted. */
export async function setupForms(sb: SupabaseClient, ws: Ws): Promise<void> {
  const { error } = await sb.rpc("forms_setup", { p_ws: ws.id, p_forms: [LEAD, QUESTIONNAIRE].map((t) => ({ key: slugOf(ws.name, t.name) || `form-${more()}`, name: t.name, kind: t.kind, draft: t.form() })) });
  if (error) throw new Error(error.message);
}

/** A new form or template, with an address made from its name. Gives back its id. */
export async function makeForm(sb: SupabaseClient, ws: Ws, row: { name: string; kind: "lead" | "client"; draft: Form; is_template?: boolean }): Promise<string> {
  const name = row.name.trim().slice(0, 120) || "Untitled form";
  const key = slugOf(ws.name, name);
  for (const end of ["", more(), more()]) {
    const { data, error } = await sb.from("forms").insert({ ...row, name, workspace_id: ws.id, key: [key, end].filter(Boolean).join("-").padStart(3, "f") }).select("id").single();
    if (data) return data.id as string;
    if (error.code !== "23505") throw new Error(plainError(error.message, "Couldn't create the form"));
  }
  throw new Error("Couldn't create the form");
}
