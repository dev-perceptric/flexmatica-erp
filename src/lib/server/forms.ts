import "server-only";
import { cache } from "react";
import { checkAll, isBlank, keep, MAX, questions, readForm, readSource, whoIs, type Answers } from "@/lib/forms/schema";
import { UPLOADS, type OpenForm } from "@/lib/openForm";
import { Refused, rpc, table } from "./db";

// The visitor's side of a form. A form is reached by its public key, or by one client's private token.

type Raw = Omit<OpenForm, "form"> & { id: string; body: unknown };
const isToken = (door: string) => /^[0-9a-f]{64}$/.test(door);
const at = async (door: string) => (isToken(door) || /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/i.test(door) ? rpc<Raw | null>("form_open", isToken(door) ? { p_key: null, p_token: door } : { p_key: door }) : null);

export const openForm = cache(async (door: string): Promise<OpenForm | null> => {
  const r = await at(door);
  return r && { name: r.name, kind: r.kind, version: r.version, form: readForm(r.body), state: r.state, opens_on: r.opens_on, agency: r.agency, logo: r.logo, client: r.client, answers: r.answers, files: r.files ?? [], meeting: r.meeting };
});
async function must(door: string): Promise<Raw> {
  const r = await at(door);
  if (!r) throw new Refused("Form not found");
  if (r.state === "answered") throw new Refused("This form was already submitted");
  if (r.state !== "open") throw new Refused("This form is closed");
  return r;
}
/** Only answers to questions the form has. */
function own(body: unknown, raw: unknown): Answers {
  const a = (raw && typeof raw === "object" ? raw : {}) as Answers;
  return Object.fromEntries(questions(readForm(body)).flatMap((q) => (q.id in a ? [[q.id, a[q.id]]] : [])));
}
const token = (door: string) => (isToken(door) ? door : null);

export async function seenForm(door: string, step: unknown) {
  const r = await must(door);
  if (typeof step === "string" && step.length <= 40) await rpc("form_seen", { p_form: r.id, p_step: step, p_token: token(door) });
  return {};
}
/** A client's progress. Only what changed comes in, and everything there is goes back, so two devices end up with the same. */
export async function keepForm(door: string, b: Record<string, unknown>) {
  const r = await must(door);
  if (!isToken(door)) return {};
  if (b.changed === undefined) return rpc("form_keep", { p_token: door, p_answers: own(r.body, b.answers) }).then(() => ({}));
  const changed = own(r.body, b.changed);
  const drop = Object.keys(changed).filter((k) => isBlank(changed[k]));
  return rpc<{ answers: Answers; files: { id: string; name: string }[] }>("form_keep_part", { p_token: door, p_set: Object.fromEntries(Object.entries(changed).filter(([k]) => !drop.includes(k))), p_drop: drop });
}

/** People take longer than this to fill in a form. */
const FAST = 2_000;
export async function submitForm(door: string, b: Record<string, unknown>, ip: string | null): Promise<{ done: true } | { errors: Record<string, string> }> {
  if (typeof b.once !== "string" || !/^[0-9a-f-]{36}$/.test(b.once)) throw new Refused("Please reload the page and try again");
  // Sent before, and only our answer got lost. It's here, whatever became of the form or its files since.
  const had = await at(door);
  const arrived = async () => Boolean(had && (await table<unknown[]>(`form_submissions?select=id&form_id=eq.${had.id}&once=eq.${b.once}`)).length);
  if (await arrived()) return { done: true };
  const r = await must(door);
  const form = readForm(r.body);
  const { values, errors } = checkAll(form, own(r.body, b.answers));
  // The names come from what was uploaded here for this form, so nobody can attach someone else's file.
  const ids = questions(form).flatMap((q) => (q.type === "file" ? ((values[q.id] as string[] | undefined) ?? []) : []));
  const files = ids.length ? await table<{ id: string; name: string }[]>(`form_files?select=id,name&form_id=eq.${r.id}&submission_id=is.null&id=in.(${ids.join(",")})`) : [];
  const names = new Map(files.map((f) => [f.id, f.name]));
  for (const q of questions(form)) if (q.type === "file" && ((values[q.id] as string[] | undefined) ?? []).some((f) => !names.has(f))) errors[q.id] = "File expired. Please upload it again";
  if (Object.keys(errors).length) {
    // The first one can arrive while this one is being read, and it takes the files with it.
    if (ids.length && (await arrived())) return { done: true };
    if (b.version !== r.version) throw new Refused("This form was updated. Please reload the page");
    return { errors };
  }
  const spam = isToken(door) ? null : typeof b.trap === "string" && b.trap ? "hidden" : typeof b.took === "number" && b.took < FAST ? "fast" : null;
  await rpc("form_submit", { p_form: r.id, p_token: token(door), p: { once: b.once, answers: keep(form, values, names), who: r.kind === "lead" ? whoIs(form, values) : {}, files: ids, source: readSource(b.source), spam }, p_ip: ip });
  return { done: true };
}

export async function uploadTo(door: string, req: Request, ip: string | null) {
  const r = await must(door);
  if (Number(req.headers.get("content-length") ?? 0) > MAX.bytes + 100_000) throw new Refused("Files can be up to 10 MB");
  const f = (await req.formData().catch(() => null))?.get("file");
  if (!(f instanceof File) || !f.size) throw new Refused("File required");
  if (f.size > MAX.bytes) throw new Refused("Files can be up to 10 MB");
  const name = f.name.replace(/[\u0000-\u001f/\\]/g, "").trim().slice(-200) || "File";
  if (!UPLOADS.some((x) => name.toLowerCase().endsWith(x))) throw new Refused("This file type is not supported");
  if (!questions(readForm(r.body)).some((q) => q.type === "file")) throw new Refused("This form takes no files");
  const id = await rpc<string>("form_upload", { p_form: r.id, p_token: token(door), p_name: name, p_type: f.type.slice(0, 120), p_data: Buffer.from(await f.arrayBuffer()).toString("base64"), p_ip: ip });
  return { id, name };
}
