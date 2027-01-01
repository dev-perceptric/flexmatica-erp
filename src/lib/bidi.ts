// The order letters are drawn in when a line mixes right-to-left writing (Hebrew, Arabic) with left-to-right: the Unicode
// bidirectional algorithm (UAX #9) for one line, without its invisible direction marks inside a line. No imports, so tests
// load it directly.

type Kind = "L" | "R" | "AL" | "EN" | "AN" | "ES" | "ET" | "CS" | "NSM" | "ON";
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** Does this text hold any right-to-left letter? */
export const hasRtl = (text: string) => RTL.test(text);

const kindOf = (c: string): Kind => {
  if (c === "\u200f") return "R";
  if (c === "\u200e") return "L";
  if (/[0-9\u06f0-\u06f9]/.test(c)) return "EN";
  if (/[\u0660-\u0669\u066b\u066c\u06dd]/.test(c)) return "AN";
  if (/\p{Mn}/u.test(c)) return "NSM";
  if (/[\u0590-\u05ff\ufb1d-\ufb4f]/.test(c)) return /\p{L}|\p{P}/u.test(c) ? "R" : "ON";
  if (/\p{Script=Arabic}/u.test(c) || /[\u061b\u061f\u0640]/.test(c)) return c === "\u060c" ? "CS" : /\p{S}/u.test(c) ? "ON" : "AL";
  if (c === "\u060c") return "CS";
  if (/[+\u2212-]/.test(c)) return "ES";
  if (/[#%\u00b0\u00b1\u2030\u066a]|\p{Sc}/u.test(c)) return "ET";
  if (/[,./:\u00a0]/.test(c)) return "CS";
  return /\p{L}|\p{Mc}|\p{Nl}|[\u00aa\u00b5\u00ba]/u.test(c) ? "L" : "ON";
};

const PAIRS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const MIRROR: Record<string, string> = Object.fromEntries(["()", "[]", "{}", "<>", "\u00ab\u00bb", "\u2039\u203a", "\u2264\u2265"].flatMap(([a, b]) => [[a!, b!], [b!, a!]]));
/** The shape a bracket takes where the line runs right to left. */
export const mirrored = (c: string) => MIRROR[c] ?? c;

/** Is this line read from the right? Its first letter decides, as in a text with direction "auto". */
export function startsRtl(chars: Iterable<string>): boolean {
  for (const c of chars) {
    const k = kindOf(c);
    if (k === "L" || k === "R" || k === "AL") return k !== "L";
  }
  return false;
}

/** The level of every letter: even ones run left to right, odd ones right to left. */
export function levelsOf(chars: string[]): number[] {
  const base = startsRtl(chars) ? 1 : 0;
  const was = chars.map(kindOf);
  const k = [...was];
  const n = k.length;
  const side: "L" | "R" = base ? "R" : "L";
  // W1 to W3: a mark takes the kind of its letter, digits after Arabic letters are Arabic.
  let strong: Kind = side;
  for (let i = 0; i < n; i++) {
    if (k[i] === "NSM") k[i] = i ? k[i - 1]! : side;
    if (k[i] === "L" || k[i] === "R" || k[i] === "AL") strong = k[i]!;
    else if (k[i] === "EN" && strong === "AL") k[i] = "AN";
  }
  for (let i = 0; i < n; i++) if (k[i] === "AL") k[i] = "R";
  // W4 to W7: signs belong to the number they stand in or beside.
  for (let i = 1; i < n - 1; i++) {
    if (k[i] === "ES" && k[i - 1] === "EN" && k[i + 1] === "EN") k[i] = "EN";
    else if (k[i] === "CS" && (k[i - 1] === "EN" || k[i - 1] === "AN") && k[i + 1] === k[i - 1]) k[i] = k[i - 1]!;
  }
  for (let i = 0; i < n; i++) {
    if (k[i] !== "ET") continue;
    let end = i;
    while (k[end] === "ET") end++;
    const near = k[i - 1] === "EN" || k[end] === "EN";
    for (; i < end; i++) k[i] = near ? "EN" : "ON";
    i--;
  }
  for (let i = 0; i < n; i++) if (k[i] === "ES" || k[i] === "CS") k[i] = "ON";
  strong = side;
  for (let i = 0; i < n; i++) {
    if (k[i] === "L" || k[i] === "R") strong = k[i]!;
    else if (k[i] === "EN" && strong === "L") k[i] = "L";
  }
  // N0: a pair of brackets goes with what it holds.
  const way = (x: Kind): "L" | "R" | null => (x === "L" ? "L" : x === "ON" ? null : "R");
  const open: [string, number][] = [];
  const pairs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (k[i] !== "ON") continue;
    const c = chars[i]!;
    if (PAIRS[c]) open.push([PAIRS[c], i]);
    else {
      const at = open.findLastIndex(([close]) => close === c);
      if (at >= 0) {
        pairs.push([open[at]![1], i]);
        open.length = at;
      }
    }
  }
  for (const [a, b] of pairs.sort((x, y) => x[0] - y[0])) {
    const inside = k.slice(a + 1, b).map(way);
    let to: Kind | null = inside.includes(side) ? side : null;
    if (!to && inside.some(Boolean)) {
      const before = k.slice(0, a).map(way).findLast(Boolean) ?? side;
      to = before === side ? side : base ? "L" : "R";
    }
    if (!to) continue;
    for (const at of [a, b]) {
      k[at] = to;
      for (let j = at + 1; was[j] === "NSM"; j++) k[j] = to;
    }
  }
  // N1 and N2: what is left takes its neighbours' side when they agree, else the line's.
  for (let i = 0; i < n; i++) {
    if (k[i] !== "ON") continue;
    let end = i;
    while (k[end] === "ON") end++;
    const [l, r] = [i ? way(k[i - 1]!) : side, end < n ? way(k[end]!) : side];
    for (; i < end; i++) k[i] = l === r ? l! : side;
    i--;
  }
  const levels = k.map((x) => (x === "R" ? 1 : x === "L" ? (base ? 2 : 0) : 2));
  // L1: spaces at the end stay at the line's end.
  for (let i = n - 1; i >= 0 && /\s/.test(chars[i]!); i--) levels[i] = base;
  return levels;
}

/** Runs of one level, put in the order they're drawn from left to right. */
export function visual<T extends { level: number }>(runs: T[]): T[] {
  const out = [...runs];
  for (let level = Math.max(0, ...runs.map((r) => r.level)); level > 0; level--)
    for (let i = 0; i < out.length; i++) {
      if (out[i]!.level < level) continue;
      let end = i;
      while (end < out.length && out[end]!.level >= level) end++;
      out.splice(i, end - i, ...out.slice(i, end).reverse());
      i = end;
    }
  return out;
}
