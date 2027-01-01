// What a form is: pages of questions, when a question shows, where an answer leads, and what happens at the end
// (docs/logic.md, section 21). The builder, the public page and the server all run this same code, so what a visitor
// sees is what's checked when they send.
import { STYLES, type Style } from "../brand.ts";
import { readNumber } from "../readNumber.ts";

export const TYPES = ["text", "textarea", "email", "phone", "url", "number", "choice", "multi", "dropdown", "checkbox", "date", "rating", "file", "heading", "paragraph"] as const;
export type FieldType = (typeof TYPES)[number];
export type SaveTo = "name" | "email" | "phone" | "title" | "company" | "website";
export type Choice = { id: string; label: string };
export type CondOp = "is" | "is_not" | "filled" | "empty" | "contains" | "gt" | "lt";
/** One condition on an earlier question. For choices, `values` are the ids picked from; for the rest, one word or number. */
export type Cond = { field: string; op: CondOp; values: string[] };
export type Field = {
  id: string;
  type: FieldType;
  label: string;
  help: string;
  placeholder: string;
  required: boolean;
  /** Two of these in a row share a line on a wide screen. */
  half: boolean;
  options: Choice[];
  /** A choice the visitor types themselves. */
  other: boolean;
  /** Where the answer goes on the person or the client. */
  save: SaveTo | null;
  show: Cond | null;
  min: number | null;
  max: number | null;
};
/** Where a page leads when an answer says so: a later page's id, or "end". */
export type Jump = { id: string; when: Cond; to: string };
export type Step = { id: string; title: string; fields: Field[]; jumps: Jump[] };
export type After = { kind: "message" | "redirect" | "meeting"; title: string; text: string; url: string; meeting: string };
export type Form = {
  title: string;
  intro: string;
  /** All of a page at once, or one question at a time. */
  mode: "page" | "screens";
  /** Null follows the agency's own style. */
  style: Style | null;
  logo: boolean;
  progress: boolean;
  button: string;
  steps: Step[];
  after: After;
};

export const MAX = { steps: 20, fields: 60, options: 60, files: 5, bytes: 10_000_000 };
export const hasOptions = (t: FieldType) => t === "choice" || t === "multi" || t === "dropdown";
/** Shown on the form, with no answer. */
export const isText = (t: FieldType) => t === "heading" || t === "paragraph";
export const allFields = (f: Pick<Form, "steps">) => f.steps.flatMap((s) => s.fields);
export const questions = (f: Pick<Form, "steps">) => allFields(f).filter((x) => !isText(x.type));
let made = 0;
export const newId = () => `${Date.now().toString(36).slice(-5)}${(made++ % 1296).toString(36).padStart(2, "0")}${Math.floor(Math.random() * 46656).toString(36).padStart(3, "0")}`;

export const newField = (type: FieldType, more: Partial<Field> = {}): Field => ({ id: newId(), type, label: "", help: "", placeholder: "", required: false, half: false, options: [], other: false, save: null, show: null, min: null, max: null, ...more });
export const newStep = (fields: Field[] = [], title = ""): Step => ({ id: newId(), title, fields, jumps: [] });
export const DONE = { title: "Thank you", text: "Your answers have been received." };
export const newForm = (more: Partial<Form> = {}): Form => ({ title: "", intro: "", mode: "page", style: null, logo: true, progress: true, button: "Submit", steps: [newStep()], after: { kind: "message", ...DONE, url: "", meeting: "" }, ...more });

/** The conditions a question can be read with. */
export const opsFor = (t: FieldType): CondOp[] => (hasOptions(t) ? ["is", "is_not", "filled", "empty"] : t === "number" || t === "rating" ? ["gt", "lt", "filled", "empty"] : t === "checkbox" || t === "file" || t === "date" ? ["filled", "empty"] : ["contains", "filled", "empty"]);
export const OP_WORDS: Record<CondOp, string> = { is: "is", is_not: "is not", filled: "is answered", empty: "is not answered", contains: "contains", gt: "is over", lt: "is under" };
export const needsValues = (op: CondOp) => op !== "filled" && op !== "empty";

// Reading what was saved -----------------------------------------------------------------------------------------------

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
const list = (v: unknown) => (Array.isArray(v) ? v : []) as unknown[];
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, max) : "");
const id = (v: unknown) => (typeof v === "string" && /^[\w-]{1,40}$/.test(v) ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** The questions each contact field can come from. */
export const savesFor = (t: FieldType): SaveTo[] => (t === "email" ? ["email"] : t === "phone" ? ["phone"] : t === "url" ? ["website"] : t === "text" ? ["name", "company", "title"] : t === "dropdown" ? ["title"] : []);

/** https only, so a form can't send people to a script or an app. */
export function safeUrl(raw: string): string | null {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
    return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".") ? u.href : null;
  } catch {
    return null;
  }
}

/** A saved form, made complete. What isn't what it should be is left out, so the rest of the code never has to ask. */
export function readForm(raw: unknown): Form {
  const r = obj(raw);
  const steps: Step[] = list(r.steps).slice(0, MAX.steps).map((s) => {
    const x = obj(s);
    return {
      id: id(x.id) || newId(),
      title: text(x.title, 120),
      fields: list(x.fields).slice(0, MAX.fields).flatMap((f): Field[] => {
        const y = obj(f);
        const type = TYPES.find((t) => t === y.type);
        if (!type || !id(y.id)) return [];
        const [min, max] = [num(y.min), num(y.max)];
        return [{
          id: id(y.id), type, label: text(y.label, 300), help: text(y.help, 500), placeholder: text(y.placeholder, 200), required: y.required === true && !isText(type), half: y.half === true,
          options: hasOptions(type) ? list(y.options).slice(0, MAX.options).flatMap((o) => (id(obj(o).id) ? [{ id: id(obj(o).id), label: text(obj(o).label, 200) }] : [])) : [],
          other: hasOptions(type) && y.other === true, save: savesFor(type).find((k) => k === y.save) ?? null, show: cond(y.show), min, max,
        }];
      }),
      jumps: list(x.jumps).slice(0, 20).flatMap((j) => { const [y, when] = [obj(j), cond(obj(j).when)]; return when && id(y.to) ? [{ id: id(y.id) || newId(), when, to: id(y.to) }] : []; }),
    };
  });
  const a = obj(r.after);
  const kind = (["message", "redirect", "meeting"] as const).find((k) => k === a.kind) ?? "message";
  return {
    title: text(r.title, 200), intro: text(r.intro, 2000), mode: r.mode === "screens" ? "screens" : "page", style: STYLES.find((s) => s.value === r.style)?.value ?? null, logo: r.logo !== false, progress: r.progress !== false,
    button: text(r.button, 60) || "Submit", steps: steps.length ? steps : [newStep()],
    after: { kind, title: text(a.title, 200), text: text(a.text, 2000), url: text(a.url, 1000), meeting: id(a.meeting) },
  };
}
function cond(raw: unknown): Cond | null {
  const c = obj(raw);
  const op = (Object.keys(OP_WORDS) as CondOp[]).find((o) => o === c.op);
  return op && id(c.field) ? { field: id(c.field), op, values: list(c.values).filter((v): v is string => typeof v === "string").slice(0, MAX.options).map((v) => v.slice(0, 200)) } : null;
}

// Answers --------------------------------------------------------------------------------------------------------------

/** By question id: words, a list of choice ids or file ids, a tick. */
export type Answers = Record<string, unknown>;
/** The visitor's own words for "Other". */
export const OTHER = "other:";
export const isBlank = (v: unknown) => v === undefined || v === null || v === false || (typeof v === "string" && (!v.trim() || v === OTHER)) || (Array.isArray(v) && !v.length);

/** A number as typed, the same for a condition and for the answer itself: "1,500" is fifteen hundred and "1,5" is one and a half. */
const amount = (v: string | undefined) => readNumber(v ?? "") ?? Number.NaN;

export function holds(c: Cond, v: unknown): boolean {
  const have = isBlank(v) ? [] : (Array.isArray(v) ? v : [v]).map(String);
  // "Other" is picked whatever they typed for it.
  const picked = have.map((x) => (x.startsWith(OTHER) ? "other" : x));
  switch (c.op) {
    case "filled": return have.length > 0;
    case "empty": return have.length === 0;
    case "is": return picked.some((x) => c.values.includes(x));
    case "is_not": return !picked.some((x) => c.values.includes(x));
    case "contains": return have.some((x) => x.toLowerCase().includes((c.values[0] ?? "").trim().toLowerCase()));
    case "gt": return have.length > 0 && amount(have[0]) > amount(c.values[0]);
    case "lt": return have.length > 0 && amount(have[0]) < amount(c.values[0]);
  }
}

/** The pages a visitor goes through with these answers, and the questions they see on the way. A condition only reads questions
 *  already seen, so nothing hidden ever decides anything. */
export function walk(f: Pick<Form, "steps">, a: Answers): { path: number[]; shown: Set<string> } {
  const shown = new Set<string>();
  const path: number[] = [];
  const hits = (c: Cond) => shown.has(c.field) && holds(c, a[c.field]);
  for (let i = 0; i < f.steps.length; ) {
    const s = f.steps[i]!;
    const before = shown.size;
    for (const x of s.fields) if (!x.show || hits(x.show)) shown.add(x.id);
    // A page with nothing to show is passed over.
    if (shown.size > before) path.push(i);
    const jump = s.jumps.find((j) => (j.to === "end" || f.steps.findIndex((t) => t.id === j.to) > i) && hits(j.when));
    if (jump?.to === "end") break;
    i = jump ? f.steps.findIndex((t) => t.id === jump.to) : i + 1;
  }
  return { path: path.length ? path : [0], shown };
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FILE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** One answer: clean, or what's wrong with it. No value when there's nothing in it. */
export function check(f: Field, raw: unknown): { value?: string | string[] | true; error?: string } {
  if (f.type === "checkbox") return raw === true ? { value: true } : f.required ? { error: "Confirmation required" } : {};
  const need = f.required ? { error: hasOptions(f.type) || f.type === "rating" ? "Selection required" : f.type === "file" ? "File required" : "Answer required" } : {};
  if (f.type === "multi" || f.type === "file") {
    const all = [...new Set((Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === "string"))];
    if (f.type === "file") {
      const ids = all.filter((x) => FILE.test(x));
      return !ids.length ? need : ids.length > MAX.files ? { error: `Up to ${MAX.files} files` } : { value: ids };
    }
    const ok = all.filter((x) => known(f, x)).map((x) => x.trim());
    if (!ok.length) return need;
    if (f.max && ok.length > f.max) return { error: `Up to ${f.max} selections` };
    if (f.min && ok.length < f.min) return { error: `At least ${f.min} selections required` };
    return { value: ok };
  }
  const v = (typeof raw === "string" ? raw : typeof raw === "number" ? String(raw) : "").trim().slice(0, 5000);
  if (!v || v === OTHER) return need;
  switch (f.type) {
    case "choice": case "dropdown": return known(f, v) ? { value: v } : { error: "Selection required" };
    case "email": return EMAIL.test(v) && v.length <= 254 ? { value: v.toLowerCase() } : { error: "Valid email address required" };
    case "phone": return /^[+\d\s().-]{6,40}$/.test(v) && v.replace(/\D/g, "").length >= 6 ? { value: v } : { error: "Valid phone number required" };
    case "url": { const u = /\s/.test(v) ? null : safeUrl(v.replace(/^http:/i, "https:")); return u ? { value: v.slice(0, 1000) } : { error: "Valid website required" }; }
    case "date": return DATE.test(v) && !Number.isNaN(Date.parse(v)) ? { value: v } : { error: "Valid date required" };
    case "rating": { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= (f.max ?? 5) ? { value: v } : { error: "Selection required" }; }
    case "number": {
      const n = amount(v);
      if (Number.isNaN(n)) return { error: "Number required" };
      if (f.min !== null && n < f.min) return { error: `At least ${f.min} required` };
      if (f.max !== null && n > f.max) return { error: `Up to ${f.max} allowed` };
      return { value: String(n) };
    }
    default: return f.type === "text" && v.length > 1000 ? { error: "Shorter answer required" } : { value: v };
  }
}
const known = (f: Field, v: string) => f.options.some((o) => o.id === v) || (f.other && v.startsWith(OTHER) && v.length > OTHER.length && v.length <= 300);

/** Every answer that counts: only what was on their way through the form. */
export function checkAll(f: Form, a: Answers, only?: number): { values: Record<string, string | string[] | true>; errors: Record<string, string> } {
  const { path, shown } = walk(f, a);
  const values: Record<string, string | string[] | true> = {};
  const errors: Record<string, string> = {};
  for (const i of only === undefined ? path : [only]) for (const x of f.steps[i]!.fields) {
    if (!shown.has(x.id) || isText(x.type)) continue;
    const r = check(x, a[x.id]);
    if (r.error) errors[x.id] = r.error;
    else if (r.value !== undefined) values[x.id] = r.value;
  }
  return { values, errors };
}

/** An answer as it was asked and given, kept with the submission. */
export type Kept = { id: string; type: FieldType; label: string; value: string | string[] };
export const labelOf = (f: Field, v: string) => (v.startsWith(OTHER) ? v.slice(OTHER.length) : (f.options.find((o) => o.id === v)?.label ?? v));
export function keep(f: Form, values: Record<string, string | string[] | true>, files: Map<string, string> = new Map()): Kept[] {
  return questions(f).flatMap((x) => {
    const v = values[x.id];
    if (v === undefined) return [];
    const value = v === true ? "Yes" : x.type === "file" ? (v as string[]).map((k) => `${k}:${files.get(k) ?? "File"}`) : Array.isArray(v) ? v.map((k) => labelOf(x, k)) : hasOptions(x.type) ? labelOf(x, v) : v;
    return [{ id: x.id, type: x.type, label: x.label || "Untitled", value }];
  });
}
/** Who sent it. A question marked for it wins; else the first email address, phone number and website. */
export function whoIs(f: Form, values: Record<string, string | string[] | true>): Partial<Record<SaveTo, string>> {
  const out: Partial<Record<SaveTo, string>> = {};
  for (const x of questions(f)) {
    const v = values[x.id];
    if (x.save && typeof v === "string" && !out[x.save]) out[x.save] = labelOf(x, v);
  }
  for (const x of questions(f)) {
    const v = values[x.id];
    const k = x.type === "email" ? "email" : x.type === "phone" ? "phone" : null;
    if (k && typeof v === "string" && !out[k]) out[k] = v;
  }
  return out;
}

// What has to be finished before it can be published -------------------------------------------------------------------

/** `soft` is worth a look, and can be published anyway. */
export type Problem = { text: string; step?: string; field?: string; soft?: true };

/** How a lead can get to the end without being asked for their email: the question's own condition, or the page rule that goes
 *  past it. Null when every way there asks. What someone would answer isn't known here, so any rule may be taken. */
function pastEmail(f: Form): Problem | null {
  const asks = f.steps.map((s) => s.fields.some((x) => x.type === "email" && x.required && !x.show));
  const at = (to: string) => (to === "end" ? f.steps.length : f.steps.findIndex((s) => s.id === to));
  // Pages someone can be on without having been asked, and the rule that first went past a page that asks.
  const via = new Map<number, { page: number } | null>([[0, null]]);
  for (let i = 0; i < f.steps.length; i++) {
    if (!via.has(i) || asks[i]) continue;
    const s = f.steps[i]!;
    for (const j of s.jumps) {
      const to = at(j.to);
      if (to > i && !via.has(to)) via.set(to, asks.slice(i + 1, to).some(Boolean) ? { page: i } : via.get(i)!);
    }
    if (!via.has(i + 1)) via.set(i + 1, via.get(i)!);
  }
  const end = via.get(f.steps.length);
  if (end === undefined) return null;
  const x = questions(f).find((q) => q.type === "email" && q.required && q.show);
  if (end) return { text: `Rule of page ${end.page + 1} can skip the email question. Leads without an email address don't become clients`, step: f.steps[end.page]!.id, soft: true };
  return { text: `“${x?.label.trim() || "Email question"}” is hidden for some visitors. Leads without an email address don't become clients`, step: f.steps.find((s) => s.fields.some((q) => q.id === x?.id))?.id, field: x?.id, soft: true };
}
export function problems(f: Form, kind: "lead" | "client"): Problem[] {
  const out: Problem[] = [];
  if (!questions(f).length) out.push({ text: "At least one question required", step: f.steps[0]!.id });
  if (kind === "lead" && questions(f).length && !questions(f).some((x) => x.type === "email" && x.required)) out.push({ text: "Required email question missing" });
  else if (kind === "lead" && questions(f).length) { const p = pastEmail(f); if (p) out.push(p); }
  const seen = new Map<string, Field>();
  const bad = (c: Cond) => {
    const q = seen.get(c.field);
    if (!q || !opsFor(q.type).includes(c.op)) return true;
    return needsValues(c.op) && !c.values.some((v) => (hasOptions(q.type) ? q.options.some((o) => o.id === v) || (q.other && v === "other") : v.trim()));
  };
  f.steps.forEach((s, i) => {
    for (const x of s.fields) {
      const name = x.label.trim() || "Untitled question";
      const at = { step: s.id, field: x.id };
      if (!x.label.trim()) out.push({ text: isText(x.type) ? "Empty text" : "Question without text", ...at });
      if (hasOptions(x.type) && x.options.filter((o) => o.label.trim()).length < (x.other ? 1 : 2)) out.push({ text: `“${name}” requires at least two choices`, ...at });
      else if (x.options.some((o) => !o.label.trim())) out.push({ text: `“${name}” has an empty choice`, ...at });
      if (x.show && bad(x.show)) out.push({ text: `Display condition of “${name}” is incomplete`, ...at });
      seen.set(x.id, x);
    }
    for (const j of s.jumps) if (bad(j.when) || (j.to !== "end" && f.steps.findIndex((t) => t.id === j.to) <= i)) out.push({ text: `Rule of page ${i + 1} is incomplete`, step: s.id });
  });
  if (f.after.kind === "redirect" && !safeUrl(f.after.url)) out.push({ text: "Web address of the redirect required", step: "after" });
  if (f.after.kind === "meeting" && !f.after.meeting) out.push({ text: "Meeting type required", step: "after" });
  return out;
}

/** What a form reads when a question goes: its conditions and rules go too, rather than asking about nothing. */
export function without(f: Form, field: string): Form {
  return { ...f, steps: f.steps.map((s) => ({ ...s, fields: s.fields.filter((x) => x.id !== field).map((x) => (x.show?.field === field ? { ...x, show: null } : x)), jumps: s.jumps.filter((j) => j.when.field !== field) })) };
}
/** A copy with new ids, for duplicates and templates. */
export function copyForm(f: Form): Form {
  const ids = new Map<string, string>([["end", "end"], ["other", "other"]]);
  const to = (x: string) => ids.get(x) ?? ids.set(x, newId()).get(x)!;
  // A choice's id keeps to its question, so conditions still find it.
  const c = (x: Cond | null) => (x ? { ...x, field: to(x.field), values: x.values.map((v) => ids.get(v) ?? v) } : null);
  for (const s of f.steps) { to(s.id); for (const x of s.fields) { to(x.id); x.options.forEach((o) => to(o.id)); } }
  return { ...f, steps: f.steps.map((s) => ({ ...s, id: to(s.id), fields: s.fields.map((x) => ({ ...x, id: to(x.id), options: x.options.map((o) => ({ ...o, id: to(o.id) })), show: c(x.show) })), jumps: s.jumps.map((j) => ({ ...j, id: newId(), when: c(j.when)!, to: to(j.to) })) })) };
}

/** A condition in words: "Monthly budget is Under $1,000 or $1,000 to $2,500". */
export function condWords(f: Pick<Form, "steps">, c: Cond): string {
  const q = allFields(f).find((x) => x.id === c.field);
  const words = c.values.map((v) => (v === "other" ? "Other" : q && hasOptions(q.type) ? (q.options.find((o) => o.id === v)?.label ?? "") : v)).filter(Boolean);
  return `${q?.label.trim() || "Untitled question"} ${OP_WORDS[c.op]}${needsValues(c.op) ? ` ${words.join(" or ") || "…"}` : ""}`;
}

/** The end of a form's address: "Bright Search" and "Lead form" make bright-search-lead-form. */
export const slugOf = (...words: string[]) => words.join(" ").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");

// Where they came from -------------------------------------------------------------------------------------------------

export const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;
export type Source = Partial<Record<"page" | "referrer" | "way" | (typeof UTM)[number], string>>;
/** A page's address without its query, which can hold someone's data. The five campaign words are kept apart. */
function pageOnly(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  try {
    const u = new URL(raw);
    return /^https?:$/.test(u.protocol) ? `${u.origin}${u.pathname}`.slice(0, 500) : undefined;
  } catch {
    return undefined;
  }
}
export function readSource(raw: unknown): Source {
  const r = obj(raw);
  const out: Source = {};
  const [page, referrer] = [pageOnly(r.page), pageOnly(r.referrer)];
  if (page) out.page = page;
  if (referrer) out.referrer = referrer;
  out.way = (["link", "website", "popup", "qr"] as const).find((w) => w === r.way) ?? "link";
  for (const k of UTM) { const v = text(r[k], 200).trim(); if (v) out[k] = v; }
  return out;
}
const WAYS: Record<string, string> = { link: "Link", website: "Website", popup: "Website popup", qr: "QR code" };
const site = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
/** One short name for it: the campaign, the site that sent them, or how the form was opened. */
export function sourceWords(s: Source): string {
  if (s.utm_source) return [s.utm_source, s.utm_medium].filter(Boolean).join(", ");
  if (s.referrer && !(s.page && site(s.page) === site(s.referrer))) return site(s.referrer);
  return WAYS[s.way ?? "link"] ?? "Link";
}
/** Everything known, for the submission's own page. */
export const sourceFacts = (s: Source): [string, string][] =>
  ([["Channel", WAYS[s.way ?? ""]], ["Page", s.page], ["Referrer", s.referrer], ["Campaign source", s.utm_source], ["Campaign medium", s.utm_medium], ["Campaign", s.utm_campaign], ["Campaign term", s.utm_term], ["Campaign content", s.utm_content]] as [string, string | undefined][])
    .filter((x): x is [string, string] => Boolean(x[1]));
