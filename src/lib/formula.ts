// A formula on a task: worked out where it's shown, from the task's own values (docs/logic.md, section 40).
// It keeps fields as {id}, so renaming one never breaks it. On screen the same formula has names between the braces.

/** A day counts as one: a day and a number is a later day, and two days make a number. */
export type Day = { day: string };
export type FormulaValue = number | string | boolean | Day | null;
type Node =
  | { at: "value"; v: FormulaValue }
  | { at: "field"; key: string }
  | { at: "minus"; x: Node }
  | { at: "op"; op: string; a: Node; b: Node }
  | { at: "call"; name: string; args: Node[] };

/** Why a formula can't be read or worked out, in one line. */
export class FormulaError extends Error {}
const no = (why: string): never => { throw new FormulaError(why); };

/** What each function takes: the fewest and the most values. */
const ARGS: Record<string, [number, number]> = {
  IF: [2, 3], AND: [1, 20], OR: [1, 20], NOT: [1, 1], EMPTY: [1, 1], ROUND: [1, 2], ABS: [1, 1], MIN: [1, 20], MAX: [1, 20], SUM: [1, 20], UPPER: [1, 1], LOWER: [1, 1], LEN: [1, 1], CONCAT: [1, 20], TODAY: [0, 0], NOW: [0, 0], DAYS: [2, 2],
};
export const FUNCTIONS = Object.keys(ARGS);
/** What every task has, and a formula can use by name. */
export const TASK_VALUES: { key: string; label: string }[] = [
  { key: "title", label: "Title" }, { key: "status", label: "Status" }, { key: "priority", label: "Priority" }, { key: "estimate", label: "Estimate" }, { key: "start", label: "Start date" }, { key: "due", label: "Due date" }, { key: "created", label: "Created" }, { key: "done", label: "Done on" },
];

const TOKEN = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|"((?:[^"\\]|\\.)*)"|\{([^{}]+)\}|([A-Za-z]+)|(<=|>=|<>|!=|==|[-+*/%&=<>(),]))/y;
type Token = { k: "num" | "text" | "field" | "word" | "sign"; v: string };
function tokens(s: string): Token[] {
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  let at = 0;
  while (s.slice(at).trim()) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(s);
    if (!m) return no(`Can't read “${s.slice(at).trim().slice(0, 12)}”`);
    at = TOKEN.lastIndex;
    if (m[1] !== undefined) out.push({ k: "num", v: m[1] });
    else if (m[2] !== undefined) out.push({ k: "text", v: m[2].replace(/\\(.)/g, "$1") });
    else if (m[3] !== undefined) out.push({ k: "field", v: m[3].trim() });
    else if (m[4] !== undefined) out.push({ k: "word", v: m[4].toUpperCase() });
    else out.push({ k: "sign", v: m[5]! });
  }
  return out;
}

const LEVEL: Record<string, number> = { "=": 1, "==": 1, "!=": 1, "<>": 1, "<": 1, "<=": 1, ">": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "%": 4 };
const DEEP = 60;
function parse(s: string): Node {
  const list = tokens(s);
  let i = 0;
  const is = (v: string) => list[i]?.k === "sign" && list[i]!.v === v;
  const need = (v: string) => { if (!is(v)) no(v === ")" ? "A ) is missing" : `A ${v} is missing`); i++; };
  function one(deep: number): Node {
    if (deep > DEEP) return no("This formula is nested too deeply");
    const t = list[i++];
    if (!t) return no("The formula stops halfway");
    if (t.k === "num") return { at: "value", v: Number(t.v) };
    if (t.k === "text") return { at: "value", v: t.v };
    if (t.k === "field") return { at: "field", key: t.v };
    if (t.k === "word") {
      if (t.v === "TRUE" || t.v === "FALSE") return { at: "value", v: t.v === "TRUE" };
      const takes = ARGS[t.v] ?? no(`${t.v} isn't a function`);
      need("(");
      const args: Node[] = [];
      if (!is(")")) for (;;) { args.push(from(0, deep + 1)); if (!is(",")) break; i++; }
      need(")");
      if (args.length < takes[0] || args.length > takes[1]) no(`${t.v} takes ${takes[0] === takes[1] ? takes[0] : `${takes[0]} to ${takes[1]}`} ${takes[1] === 1 ? "value" : "values"}`);
      return { at: "call", name: t.v, args };
    }
    if (t.v === "-") return { at: "minus", x: from(5, deep + 1) };
    if (t.v === "(") { const x = from(0, deep + 1); need(")"); return x; }
    return no(`Can't start with ${t.v}`);
  }
  function from(low: number, deep: number): Node {
    let a = one(deep);
    for (;;) {
      const t = list[i];
      const l = t?.k === "sign" ? LEVEL[t.v] : undefined;
      if (l === undefined || l < low || !l) return a;
      i++;
      a = { at: "op", op: t!.v, a, b: from(l + 1, deep + 1) };
    }
  }
  const all = from(0, 0);
  const left = list[i];
  if (left) no(left.k === "sign" ? `${left.v} is out of place` : "Something is missing between two values");
  return all;
}
const seen = new Map<string, Node | FormulaError>();
function read(s: string): Node {
  let got = seen.get(s);
  if (!got) {
    try { got = parse(s); } catch (e) { got = e instanceof FormulaError ? e : new FormulaError("Can't read this formula"); }
    if (seen.size > 500) seen.clear();
    seen.set(s, got);
  }
  if (got instanceof FormulaError) throw got;
  return got;
}

const isDay = (v: FormulaValue): v is Day => typeof v === "object" && v !== null;
const DAY = 86_400_000;
const num = (v: FormulaValue): number => {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return no(isDay(v) ? "A date can't be used as a number" : "A text can't be used as a number");
};
const text = (v: FormulaValue): string => (v === null ? "" : isDay(v) ? v.day : typeof v === "boolean" ? (v ? "Yes" : "No") : String(typeof v === "number" ? tidy(v) : v));
/** 0.1 + 0.2 is 0.3. */
const tidy = (n: number) => Number(n.toPrecision(12));
const later = (d: Day, n: number): Day => {
  const at = Date.parse(`${d.day}T00:00:00Z`) + Math.round(n) * DAY;
  return Number.isFinite(at) && Math.abs(at) < 8e15 ? { day: new Date(at).toISOString().slice(0, 10) } : no("This date is out of reach");
};
const apart = (a: Day, b: Day) => Math.round((Date.parse(`${a.day}T00:00:00Z`) - Date.parse(`${b.day}T00:00:00Z`)) / DAY);
/** A date typed as a text counts as one next to a date. */
const asDay = (v: FormulaValue): FormulaValue => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`)) ? { day: v } : v);
const same = (a: FormulaValue, b: FormulaValue) => (typeof a === "number" && typeof b === "number" ? tidy(a) === tidy(b) : text(a).toLowerCase() === text(b).toLowerCase());

/** `of` gives a field's value. A field that's gone throws. */
export function work(formula: string, of: (key: string) => FormulaValue, today: string): FormulaValue {
  const go = (n: Node): FormulaValue => {
    if (n.at === "value") return n.v;
    if (n.at === "field") return of(n.key);
    if (n.at === "minus") { const x = go(n.x); return x === null ? null : -num(x); }
    if (n.at === "op") return op(n.op, go(n.a), go(n.b));
    const { name, args } = n;
    if (name === "TODAY" || name === "NOW") return { day: today };
    if (name === "IF") { const c = go(args[0]!); return truth(c) ? go(args[1]!) : args[2] ? go(args[2]) : null; }
    if (name === "AND") return args.every((a) => truth(go(a)));
    if (name === "OR") return args.some((a) => truth(go(a)));
    const v = args.map(go);
    if (name === "NOT") return !truth(v[0]!);
    if (name === "EMPTY") return v[0] === null || v[0] === "";
    // Texts put an empty one in as nothing. For the rest there's no answer until everything is filled in.
    if (name === "CONCAT") return v.map(text).join("") || null;
    if (name === "SUM" || name === "MIN" || name === "MAX") {
      const some = v.filter((x) => x !== null);
      if (!some.length) return null;
      if (name !== "SUM" && some.every(isDay)) { const days = (some as Day[]).map((d) => d.day).sort(); return { day: name === "MIN" ? days[0]! : days.at(-1)! }; }
      const nums = some.map(num);
      return tidy(name === "SUM" ? nums.reduce((a, b) => a + b, 0) : Math[name === "MIN" ? "min" : "max"](...nums));
    }
    if (v.some((x) => x === null)) return null;
    const a = v[0]!;
    if (name === "ROUND") { const p = 10 ** Math.max(0, Math.min(10, v[1] === undefined ? 0 : Math.round(num(v[1])))); return Math.round(tidy(num(a) * p)) / p; }
    if (name === "ABS") return Math.abs(num(a));
    if (name === "UPPER") return text(a).toUpperCase();
    if (name === "LOWER") return text(a).toLowerCase();
    if (name === "LEN") return [...text(a)].length;
    const from = asDay(a), to = asDay(v[1]!);
    return isDay(from) && isDay(to) ? apart(to, from) : no("DAYS needs two dates");
  };
  const out = go(read(formula));
  return typeof out === "number" && !Number.isFinite(out) ? no("This number is too large") : out;
}
const truth = (v: FormulaValue) => v !== null && v !== "" && v !== false && v !== 0;
function op(o: string, a: FormulaValue, b: FormulaValue): FormulaValue {
  if (o === "&") return text(a) + text(b) || null;
  if (o === "=" || o === "==") return same(a, b);
  if (o === "!=" || o === "<>") return !same(a, b);
  if (a === null || b === null) return null;
  if (isDay(a) || isDay(b)) { a = asDay(a); b = asDay(b); }
  if (o === "<" || o === "<=" || o === ">" || o === ">=") {
    const d = isDay(a) && isDay(b) ? apart(a, b) : isDay(a) || isDay(b) ? no("A date can only be compared with a date") : typeof a === "string" && typeof b === "string" ? a.localeCompare(b) : tidy(num(a) - num(b));
    return o === "<" ? d < 0 : o === "<=" ? d <= 0 : o === ">" ? d > 0 : d >= 0;
  }
  if (isDay(a)) return isDay(b) ? (o === "-" ? apart(a, b) : no("Two dates can only be subtracted")) : o === "+" ? later(a, num(b)) : o === "-" ? later(a, -num(b)) : no("A date can only go some days on or back");
  if (isDay(b)) return o === "+" ? later(b, num(a)) : no("A date can only go some days on or back");
  const x = num(a), y = num(b);
  if (o === "+") return tidy(x + y);
  if (o === "-") return tidy(x - y);
  if (o === "*") return tidy(x * y);
  if (y === 0) return no("Can't divide by zero");
  return tidy(o === "/" ? x / y : x % y);
}

/** Every field a formula reads, by what's between the braces. A text between quotes can hold braces too. */
export function refsOf(formula: string): string[] {
  const out = new Set<string>();
  const go = (n: Node): void => { if (n.at === "field") out.add(n.key); else if (n.at === "op") { go(n.a); go(n.b); } else if (n.at === "call") n.args.forEach(go); else if (n.at !== "value") go(n.x); };
  go(read(formula));
  return [...out];
}
type Named = { id: string; name: string };
/** Changes what's between the braces, and leaves texts alone. */
const swap = (formula: string, to: (key: string) => string | null) => formula.replace(/"(?:[^"\\]|\\.)*"|\{([^{}]+)\}/g, (all, key?: string) => { if (key === undefined) return all; const t = to(key.trim()); return t === null ? all : `{${t}}`; });
/** As it's kept, from what was typed. A name of the project's own goes before what every task has. */
export function toIds(typed: string, fields: Named[]): string {
  return swap(typed, (key) => { const k = key.toLowerCase(); return fields.find((f) => f.name.toLowerCase() === k)?.id ?? TASK_VALUES.find((t) => t.label.toLowerCase() === k)?.key ?? null; });
}
export const toNames = (kept: string, fields: Named[]): string => swap(kept, (key) => fields.find((f) => f.id === key)?.name ?? TASK_VALUES.find((t) => t.key === key)?.label ?? null);

/** Why a formula can't be saved, in one line. `own` is the field it's for. */
export function formulaProblem(kept: string, fields: (Named & { kind: string; formula: string })[], own: string | null): string | null {
  if (!kept.trim()) return "Formula required";
  try {
    const gone = refsOf(kept).find((k) => !fields.some((f) => f.id === k) && !TASK_VALUES.some((t) => t.key === k));
    if (gone) return `There's no field called ${gone}`;
    // Round in a circle there's no answer.
    const reach = (k: string, past: string[]): boolean => {
      if (k === own) return true;
      const f = fields.find((x) => x.id === k && x.kind === "formula");
      if (!f || past.includes(k)) return false;
      try { return refsOf(f.formula).some((r) => reach(r, [...past, k])); } catch { return false; }
    };
    if (own && refsOf(kept).some((k) => reach(k, []))) return "A formula can't use its own answer";
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Can't read this formula";
  }
}
