// Filters written as words: `Status is Doing and (Due date before today or Priority is one of High, Urgent)`.
// They become the same groups the advanced filter makes, and any group can be written back as words (docs/logic.md, section 36).

import { parseDay } from "./calendarGrid.ts";
import type { ListType } from "./fieldTypes.ts";
import { isComplete, isGroup, type Filter, type FilterGroup, type Op } from "./viewFilters.ts";

export type TypedField = { key: string; label: string; type: ListType; options?: string[]; /** It holds several values, like labels. */ many?: boolean; /** Its values are one field's choices (see viewFilters). */ joined?: boolean };
export type Suggestion = { text: string; hint?: string };
type Token = { text: string; at: number; end: number; quoted?: boolean };
type Wants = { kind: "field" } | { kind: "op"; field: TypedField } | { kind: "value"; field: TypedField; op: string } | { kind: "join"; open: boolean };
export type Parsed = { group: FilterGroup; problem?: undefined } | { group?: undefined; problem: string; /** Where in the text it is. */ at: number; /** The text ended too early, and this could follow. */ wants?: Wants };

/** The same limits the page address has. */
const RULES = 30, DEEP = 3;
const DATE_LIKE = (t: ListType) => t === "date", NUMBER = (t: ListType) => t === "number" || t === "currency";
const low = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

class Stop extends Error { at: number; wants?: Wants; constructor(message: string, at: number, wants?: Wants) { super(message); this.at = at; this.wants = wants; } }

function tokens(text: string): Token[] {
  const out: Token[] = [], re = /"((?:[^"\\]|\\.)*)("?)|>=|<=|!=|[()=<>:,]|[^\s()=<>:,"!]+|!/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0].startsWith('"')) { if (!m[2]) throw new Stop("Close the quotes", m.index); out.push({ text: m[1]!.replace(/\\(.)/g, "$1"), at: m.index, end: re.lastIndex, quoted: true }); }
    else out.push({ text: m[0], at: m.index, end: re.lastIndex });
  }
  return out;
}

// The words for each condition, longest first. "N" is a number.
const WORDS: [string, string][] = [
  ["is not one of", "nin"], ["is none of", "nin"], ["is one of", "in"], ["is not empty", "not_empty"], ["is empty", "empty"], ["is not checked", "false"], ["is checked", "true"], ["is not", "not"], ["is in the past", "past"], ["is today", "today"],
  ["in the next", "next_days"], ["in the last", "last_days"], ["is more than", "gt"], ["is less than", "lt"], ["more than", "gt"], ["less than", "lt"], ["contains", "contains"], ["before", "before"], ["after", "after"], ["is before", "before"], ["is after", "after"], ["is", "is"],
  ["!=", "not"], [">=", "gte"], ["<=", "lte"], ["=", "is"], [":", "colon"], [">", "gt"], ["<", "lt"],
];
const OFFERS: Record<ListType, string[]> = {
  text: ["contains", "is", "is not", "is one of", "is empty", "is not empty"], url: ["contains", "is empty", "is not empty"], select: ["is", "is not", "is one of", "is none of", "contains", "is empty", "is not empty"],
  number: ["is", "more than", "less than", "is empty", "is not empty"], currency: ["more than", "less than", "is empty", "is not empty"],
  date: ["is today", "is in the past", "in the next", "in the last", "more than", "before", "after", "is", "is empty", "is not empty"], checkbox: ["is checked", "is not checked"],
};
/** "more than" needs an example on a date: it counts days. */
const HINT: Record<string, string> = { "in the next": "7 days", "in the last": "7 days", "more than": "30 days ago" };

class Reader {
  i = 0; rules = 0;
  readonly t: Token[]; readonly fields: TypedField[]; readonly end: number;
  constructor(text: string, fields: TypedField[]) { this.t = tokens(text); this.fields = fields; this.end = text.length; }
  at() { return this.t[this.i]?.at ?? this.end; }
  /** Whether the words come next, one token for each. */
  sees(words: string[], from = this.i) { return words.every((w, k) => { const x = this.t[from + k]; return x && !x.quoted && low(x.text) === w; }); }
  take(words: string[]) { if (!this.sees(words)) return false; this.i += words.length; return true; }

  group(deep: number): FilterGroup {
    if (deep > DEEP) throw new Stop("Brackets can go two levels deep", this.at());
    const ors: (Filter | FilterGroup)[][] = [[this.item(deep)]];
    for (;;) {
      if (this.take(["and"])) ors.at(-1)!.push(this.item(deep));
      else if (this.take(["or"])) ors.push([this.item(deep)]);
      else break;
    }
    if (ors.length === 1) return { op: "and", items: ors[0]! };
    if (deep === DEEP && ors.some((a) => a.length > 1)) throw new Stop("Brackets can go two levels deep", this.at());
    return { op: "or", items: ors.map((a) => (a.length === 1 ? a[0]! : { op: "and", items: a })) };
  }
  item(deep: number): Filter | FilterGroup {
    if (this.take(["("])) {
      const g = this.group(deep + 1);
      if (!this.take([")"])) throw this.i < this.t.length ? new Stop("Add “and”, “or” or a closing bracket here", this.at()) : new Stop("Close the bracket", this.end, { kind: "join", open: true });
      return g.items.length === 1 ? g.items[0]! : g;
    }
    if (++this.rules > RULES) throw new Stop(`Up to ${RULES} conditions`, this.at());
    return this.rule();
  }
  /** The field whose name comes next, the longest one that fits. */
  field(): TypedField {
    if (this.i >= this.t.length) throw new Stop("Name a field", this.end, { kind: "field" });
    let best: TypedField | null = null, size = 0;
    const first = this.t[this.i]!;
    if (first.quoted) { best = this.fields.find((f) => low(f.label) === low(first.text)) ?? null; size = 1; }
    else for (const f of this.fields) {
      // The name goes through the same reader as the text, so "Budget (EUR)" still fits.
      let words: string[]; try { words = tokens(f.label).map((x) => low(x.text)); } catch { continue; }
      if (words.length > size && this.sees(words)) { best = f; size = words.length; }
    }
    if (!best) throw new Stop(`There's no field called “${first.text}”`, first.at);
    this.i += size;
    return best;
  }
  rule(): Filter | FilterGroup {
    let quant: "any" | "all" | "none" | undefined;
    for (const [w, q] of [["any", "any"], ["every", "all"], ["no", "none"]] as const) if (this.sees([w]) && !this.fields.some((f) => low(f.label).split(" ")[0] === w)) { this.i++; quant = q; break; }
    const from = this.at(), f = this.field();
    if (quant && !f.many) throw new Stop(`${f.label} holds one value, so it doesn't need “any”, “every” or “no”`, from);
    const at = this.at(), word = WORDS.map((w) => [w[0].split(" "), w[1], w[0]] as const).filter(([w]) => this.sees([...w])).sort((a, b) => b[0].length - a[0].length)[0];
    if (!word) throw this.i >= this.t.length ? new Stop(`Say what ${f.label} should be`, this.end, { kind: "op", field: f }) : new Stop(`“${this.t[this.i]!.text}” isn't a condition`, at);
    // "is Not started" names an option, though "is not" is a condition too.
    const own = f.options && this.sees(["is"]) ? this.option(f, this.i + 1)?.size ?? 0 : 0;
    if (own + 1 > word[0].length) return this.after(f, ["is", "is"], 1, quant, at);
    return this.after(f, [word[1], word[2]], word[0].length, quant, at);
  }
  /** The longest option that starts at a word. */
  option(f: TypedField, from: number): { text: string; size: number } | null {
    let best: { text: string; size: number } | null = null;
    for (const o of f.options ?? []) { let w: string[]; try { w = tokens(o).map((y) => low(y.text)); } catch { continue; } if (w.length > (best?.size ?? 0) && this.sees(w, from)) best = { text: o, size: w.length }; }
    return best;
  }
  after(f: TypedField, [op, said]: [string, string], size: number, quant: "any" | "all" | "none" | undefined, at: number): Filter | FilterGroup {
    this.i += size;
    const out = (r: Omit<Filter, "key">): Filter => ({ key: f.key, ...r, ...(quant && quant !== "any" ? { quant } : {}) }), wrong = () => new Stop(`${f.label} can't be compared with “${said}”`, at);
    const value = () => this.value(f, said);
    if (op === "empty" || op === "not_empty") return out({ op });
    if (op === "true" || op === "false") { if (f.type !== "checkbox") throw wrong(); return out({ op }); }
    if (f.type === "checkbox") {
      if (op !== "is" && op !== "colon" && op !== "not") throw wrong();
      const v = value(), yes = /^(yes|true|checked)$/i.test(v.text), no = /^(no|false|unchecked)$/i.test(v.text);
      if (!yes && !no) throw new Stop("Write yes or no", v.at);
      return out({ op: yes === (op !== "not") ? "true" : "false" });
    }
    if (DATE_LIKE(f.type)) return this.date(f, op, out, wrong);
    if (["past", "today", "next_days", "last_days", "before", "after"].includes(op)) throw wrong();
    if (NUMBER(f.type)) {
      const n = (): string => { const v = value(), t = v.text.replace(/^[^\d.-]+/, ""); if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) throw new Stop("Write a number", v.at); return String(Number(t)); };
      if (op === "gt" || op === "lt") return out({ op, value: n() });
      if (op === "gte" || op === "lte") { const v = n(); return { op: "or", items: [out({ op: op === "gte" ? "gt" : "lt", value: v }), out({ op: "in", values: [v] })] }; }
      if (op === "contains") throw wrong();
      const list = [n()]; if (op === "in" || op === "nin") while (this.take([","])) list.push(n());
      return this.listed(f, op === "not" || op === "nin", list, quant, out);
    }
    if (["gt", "lt", "gte", "lte"].includes(op)) throw wrong();
    if (op === "contains" || (op === "colon" && f.type !== "select")) return out({ op: "contains", value: this.some(value()).text });
    if (op === "in" || op === "nin") { const list = [value().text]; while (this.take([","])) list.push(value().text); return this.listed(f, op === "nin", list, quant, out); }
    const v = this.some(value());
    // Text is compared without capitals. A list of values isn't, so those come from the options.
    if (op !== "not" && f.type !== "url") return out({ op: "is", value: v.text });
    return this.listed(f, op === "not", [v.text], quant, out);
  }
  some<T extends { text: string; at: number }>(v: T): T { if (!v.text.trim()) throw new Stop("Write “is empty” instead", v.at); return v; }
  /** "Labels is not Web" is about all of them: no label is Web. */
  listed(f: TypedField, not: boolean, values: string[], quant: string | undefined, out: (r: Omit<Filter, "key">) => Filter): Filter {
    return not && f.many && !quant ? { key: f.key, op: "in", values, quant: "none" } : out({ op: not ? "nin" : "in", values });
  }
  date(f: TypedField, op: string, out: (r: Omit<Filter, "key">) => Filter, wrong: () => Stop): Filter | FilterGroup {
    const count = () => { const v = this.value(f, "days"); if (!/^\d{1,4}$/.test(v.text)) throw new Stop("Write how many days", v.at); return String(Number(v.text)); };
    const days = () => { if (!this.take(["days"]) && !this.take(["day"])) throw new Stop("Add “days”", this.at()); };
    if (op === "past") return out({ op: "over_days", value: "0" });
    if (op === "today") return out({ op: "next_days", value: "0" });
    if (op === "next_days" || op === "last_days") { const n = count(); days(); return out({ op, value: n }); }
    if (op === "gt" && !this.sees([">"], this.i - 1)) { const n = count(); days(); if (!this.take(["ago"])) throw new Stop("Add “ago”", this.at()); return this.take(["or", "never"]) ? out({ op: "stale", value: n }) : out({ op: "over_days", value: n }); }
    if (op === "contains" || (op === "lt" && !this.sees(["<"], this.i - 1))) throw wrong();
    const day = (): string => {
      const v = this.value(f, op), t = low(v.text);
      if (t === "today") return t;
      const d = /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : parseDay(v.text);
      if (!d || Number.isNaN(Date.parse(`${d}T12:00:00Z`)) || new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) !== d) throw new Stop("Write a date like 2026-02-20, or today", v.at);
      return d;
    };
    const at = this.at(), list = [day()];
    if (op === "in" || op === "nin") while (this.take([","])) list.push(day());
    // "today" moves along with the calendar, so it can only be a condition that does too.
    if (list.includes("today")) {
      if (op === "before" || op === "lt") return out({ op: "over_days", value: "0" });
      if (op === "is" || op === "colon") return out({ op: "next_days", value: "0" });
      if (op === "lte") return { op: "or", items: [out({ op: "over_days", value: "0" }), out({ op: "next_days", value: "0" })] };
      throw new Stop("Write “in the next 30 days” or a date instead", at);
    }
    if (op === "before" || op === "lt") return out({ op: "before", value: list[0]! });
    if (op === "after" || op === "gt") return out({ op: "after", value: list[0]! });
    if (op === "gte" || op === "lte") return { op: "or", items: [out({ op: op === "gte" ? "after" : "before", value: list[0]! }), out({ op: "in", values: list })] };
    return this.listed(f, op === "not" || op === "nin", list, undefined, out);
  }
  /** One value: in quotes, the longest option that fits, or the words up to a comma, a bracket, "and" or "or". */
  value(f: TypedField, op: string): { text: string; at: number } {
    const x = this.t[this.i];
    if (!x) throw new Stop("Add a value", this.end, { kind: "value", field: f, op });
    if (x.quoted) { this.i++; const own = f.options?.find((o) => low(o) === low(x.text)); return { text: own ?? x.text, at: x.at }; }
    const best = this.option(f, this.i);
    if (best) { this.i += best.size; return { text: best.text, at: x.at }; }
    const words: string[] = [];
    const single = NUMBER(f.type) || op === "days";
    while (this.i < this.t.length && !this.t[this.i]!.quoted && !/^([(),]|and|or)$/i.test(this.t[this.i]!.text)) { words.push(this.t[this.i++]!.text); if (single) break; }
    // "1,200" is one number.
    while (single && this.sees([","]) && /^\d{3}(\.\d+)?$/.test(this.t[this.i + 1]?.text ?? "") && this.t[this.i + 1]!.at === this.t[this.i]!.end && this.t[this.i]!.at === this.t[this.i - 1]!.end) { words.push(this.t[this.i + 1]!.text); this.i += 2; }
    if (!words.length) throw new Stop("Add a value here", x.at);
    return { text: words.join(single ? "" : " "), at: x.at };
  }
}

/** The group a text stands for, or what's wrong with it in words. An empty text has no conditions. */
export function readFilter(text: string, fields: TypedField[]): Parsed {
  try {
    const r = new Reader(text, fields);
    if (!r.t.length) return { group: { op: "and", items: [] } };
    const group = r.group(1);
    if (r.i < r.t.length) throw new Stop(r.sees([")"]) ? "This bracket was never opened" : "Add “and” or “or” here", r.at());
    // "At least 3" is two conditions in the list: more than 3, or 3.
    const size = (g: FilterGroup, deep: number): [number, number] => g.items.reduce<[number, number]>(([n, d], x) => { const [m, e] = isGroup(x) ? size(x, deep + 1) : [1, deep]; return [n + m, Math.max(d, e)]; }, [0, deep]);
    const [rules, deep] = size(group, 1);
    if (rules > RULES) throw new Stop(`Up to ${RULES} conditions, and “>=” and “<=” count as two`, text.length);
    if (deep > DEEP) throw new Stop("This goes more than three levels deep. “>=” and “<=” count as a level", text.length);
    return { group };
  } catch (e) {
    if (e instanceof Stop) return { problem: e.message, at: e.at, wants: e.wants };
    throw e;
  }
}

const quoted = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;
/** A value or a name as it can be typed: with quotes only where it wouldn't be read back otherwise. */
const word = (s: string) => (/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .&/'+#@_-]*$/u.test(s) && !/\s{2}|\s$/.test(s) && !s.split(" ").some((w) => /^(and|or)$/i.test(w)) ? s : quoted(s));
/** A value after "is", with quotes too where it would read as another condition, like "is not empty". */
const valueWord = (s: string, f: TypedField) => {
  const l = low(s), mixed = /^(not|one of|none of|empty|checked|in the|today)\b/.test(l) || (f.options ?? []).some((o) => low(o).replace(/^(not|one of|none of) /, "") === l && low(o) !== l);
  return mixed ? quoted(s) : word(s);
};
const nameOf = (f: TypedField) => (/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .&/'+#@_-]*$/u.test(f.label) && !/^(any|every|no)\b/i.test(f.label) ? f.label : quoted(f.label));

function ruleText(r: Filter, all: TypedField[]): string | null {
  const f = all.find((x) => x.key === r.key);
  if (!f || !isComplete(r)) return null;
  const v = r.value ?? "", list = (r.values ?? []), not = f.many && ((r.op === "in" && r.quant === "none") || (r.op === "nin" && !r.quant && f.joined));
  const listText = (no: boolean) => (list.length === 1 && list[0] !== "" ? `${no ? "is not" : "is"} ${valueWord(list[0]!, f)}` : `${no ? "is none of" : "is one of"} ${list.map((x) => valueWord(x, f)).join(", ")}`);
  if (!list.length && (r.op === "in" || r.op === "nin")) return null;
  const plain: Partial<Record<Op, string>> = {
    contains: `contains ${word(v)}`, is: `is ${valueWord(v, f)}`, empty: "is empty", not_empty: "is not empty", true: "is checked", false: "is not checked", gt: `more than ${v}`, lt: `less than ${v}`, before: `before ${v}`, after: `after ${v}`,
    next_days: v === "0" ? "is today" : `in the next ${v} days`, last_days: `in the last ${v} days`, over_days: v === "0" ? "is in the past" : `more than ${v} days ago`, stale: `more than ${v} days ago or never`, in: listText(!!not), nin: listText(true),
  };
  const before = not || !f.many ? "" : r.quant === "all" ? "every " : r.quant === "none" ? "no " : r.op === "nin" ? "any " : "";
  return `${before}${nameOf(f)} ${plain[r.op]}`;
}
/** A group in words. Rules that aren't filled in, or on a field that's gone, are left out, as the list does. */
export function writeFilter(g: FilterGroup, fields: TypedField[]): string {
  const say = (x: Filter | FilterGroup, top: boolean): string | null => {
    if (!isGroup(x)) return ruleText(x, fields);
    const parts = x.items.map((y) => say(y, false)).filter((s): s is string => !!s);
    return !parts.length ? null : parts.length === 1 ? parts[0]! : top ? parts.join(` ${x.op} `) : `(${parts.join(` ${x.op} `)})`;
  };
  return say(g, true) ?? "";
}

/** What could come next at the end of `before`, and where the word it replaces starts. */
export function suggest(before: string, fields: TypedField[]): { from: number; list: Suggestion[] } {
  const none = { from: before.length, list: [] };
  // An open quote is part of the word being typed.
  let t: Token[];
  const open = (before.match(/(?<!\\)"/g) ?? []).length % 2 ? before.lastIndexOf('"') : -1;
  try { t = tokens(open < 0 ? before : before.slice(0, open)); } catch { return none; }
  const starts = open >= 0 ? [open] : [...(/\s$|^$|[(,=:<>]$/.test(before) ? [before.length] : []), ...t.slice(-4).map((x) => x.at).reverse()];
  let best: { from: number; list: Suggestion[] } | null = null;
  for (const from of starts) {
    const typed = low(before.slice(from).replace(/^"/, "")), p = readFilter(before.slice(0, from), fields);
    let all: Suggestion[] = [];
    if (p.group) { if (from === 0) all = names(fields); else if (p.group.items.length) all = [{ text: "and" }, { text: "or" }]; }
    else if (p.wants) {
      const w = p.wants;
      all = w.kind === "field" ? names(fields)
        : w.kind === "op" ? OFFERS[w.field.type].map((o) => ({ text: o, hint: DATE_LIKE(w.field.type) ? HINT[o] : undefined }))
        : w.kind === "join" ? [{ text: "and" }, { text: "or" }, { text: ")" }]
        : w.field.type === "checkbox" ? [{ text: "yes" }, { text: "no" }]
        : w.op === "days" ? ["7 days", "14 days", "30 days"].map((d) => ({ text: d }))
        : DATE_LIKE(w.field.type) ? [{ text: "today" }] : (w.field.options ?? []).filter(Boolean).map((o) => ({ text: valueWord(o, w.field) }));
    }
    const found = all.filter((s) => low(s.text.replace(/^"/, "")).startsWith(typed) && low(s.text) !== typed).concat(typed.length > 1 ? all.filter((s) => !low(s.text).startsWith(typed) && low(s.text).includes(` ${typed}`)) : []);
    if (found.length) best = { from, list: found.slice(0, 8) };
    if (found.length || (!typed && all.length)) break;
  }
  return best ?? none;
}
const names = (fields: TypedField[]) => fields.map((f) => ({ text: nameOf(f) }));
