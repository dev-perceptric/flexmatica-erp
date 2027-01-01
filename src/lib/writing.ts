// Proposals written by AI from a template (docs/logic.md, section 19), without a server or a screen: reading an answer that's
// still arriving, putting it on the template's slides, and keeping out anything the agency never told us.

import { LAYOUT, LAYOUTS, MOST_SLIDES, newItem, type Item, type Layout, type Slide } from "./proposal.ts";

export type Written = { title: string; reply: string; missing: string[]; slides: WrittenSlide[] };
type WrittenSlide = { from: string; layout: string; heading: string; text: string; items: { title: string; text: string; value: string }[] };

const text = { type: "string" };
const shape = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: unknown) => ({ type: "array", items });
/** What the answer looks like. */
export const ANSWER = shape({
  title: text,
  slides: list(shape({ from: text, layout: { type: "string", enum: LAYOUTS }, heading: text, text, items: list(shape({ title: text, text, value: text })) })),
  reply: text,
  missing: list(text),
});

/** JSON that may stop anywhere: everything that has arrived so far. Undefined before anything has. */
export function readPartial(s: string): unknown {
  let i = 0;
  const END = Symbol();
  const skip = () => { while (i < s.length && /\s/.test(s[i]!)) i++; };
  const string = (): [string, boolean] => {
    let out = "";
    for (i++; i < s.length; i++) {
      const c = s[i]!;
      if (c === '"') return [out, (i++, true)];
      if (c !== "\\") { out += c; continue; }
      const e = s[++i];
      if (e === undefined) break;
      if (e === "u") {
        const hex = s.slice(i + 1, i + 5);
        if (hex.length < 4) break;
        out += String.fromCharCode(parseInt(hex, 16));
        i += 4;
      } else out += { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" }[e] ?? e;
    }
    i = s.length;
    return [out, false];
  };
  const value = (): unknown => {
    skip();
    const c = s[i];
    if (c === undefined) return END;
    if (c === '"') return string()[0];
    if (c === "[") {
      const out: unknown[] = [];
      for (i++; ; ) {
        skip();
        if (s[i] === undefined) return out;
        if (s[i] === "]") return (i++, out);
        if (s[i] === ",") { i++; continue; }
        const v = value();
        if (v === END) return out;
        out.push(v);
      }
    }
    if (c === "{") {
      const out: Record<string, unknown> = {};
      for (i++; ; ) {
        skip();
        if (s[i] === undefined) return out;
        if (s[i] === "}") return (i++, out);
        if (s[i] !== '"') { i++; continue; }
        const [key, whole] = string();
        skip();
        if (!whole || s[i] !== ":") return out;
        i++;
        const v = value();
        if (v === END) return out;
        out[key] = v;
      }
    }
    const word = /^[^\s,\]}]+/.exec(s.slice(i))?.[0] ?? s[i]!;
    i += word.length;
    // A number or word that touches the end may have more coming.
    if (i >= s.length) return END;
    try { return JSON.parse(word); } catch { return null; }
  };
  const v = value();
  return v === END ? undefined : v;
}

const str = (v: unknown, most: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, most) : "");
/** The answer in the app's own shape, however incomplete it is. */
export function readWritten(raw: unknown): Written {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const all = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    title: str(r.title, 200),
    reply: str(r.reply, 2000),
    missing: all(r.missing).map((m) => str(m, 160)).filter(Boolean).slice(0, 6),
    slides: all(r.slides).filter((s) => s && typeof s === "object").slice(0, MOST_SLIDES).map((s: Record<string, unknown>) => ({
      from: str(s.from, 40), layout: str(s.layout, 20), heading: str(s.heading, 200), text: str(s.text, 4000),
      items: all(s.items).filter((i) => i && typeof i === "object").map((i: Record<string, unknown>) => ({ title: str(i.title, 200), text: str(i.text, 2000), value: str(i.value, 60) })),
    })),
  };
}

/** The written slides on top of the ones they came from: those keep their id and pictures. New ones get an id that stays the
 *  same while the answer is still arriving. */
export function place(written: WrittenSlide[], before: Slide[], tag: string): Slide[] {
  const left = new Map(before.map((s) => [s.id, s]));
  return written.map((w, n) => {
    const from = left.get(w.from);
    left.delete(w.from);
    const layout = LAYOUTS.includes(w.layout as Layout) ? (w.layout as Layout) : (from?.layout ?? "text");
    const spec = LAYOUT[layout];
    const photo = (title: string) => from?.items.find((i) => i.image && i.title.trim().toLowerCase() === title.toLowerCase())?.image ?? "";
    return {
      id: from?.id ?? `${tag}-${n + 1}`, layout, heading: w.heading, text: spec.text ? w.text : "", image: spec.image ? (from?.image ?? "") : "",
      items: spec.item ? w.items.slice(0, spec.most ?? 6).map((i) => newItem({ title: i.title, text: spec.item!.text ? i.text : "", value: spec.item!.value ? i.value : "", image: spec.item!.image ? photo(i.title) : "" })) : [],
    };
  });
}

const plain = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}']+/gu, " ").trim();
const NUMBER = /\d[\d,. ]*\d|\d/g;
/** The numbers in some words, written one way: "1,250.00" and "1 250" are both 1250. */
export const numbersIn = (s: string) => (s.match(NUMBER) ?? []).flatMap((n) => {
  const n1 = n.replace(/[, ](?=\d{3}(\D|$))/g, "");
  return n1.split(/[, ]+/).map((x) => x.replace(/\.$/, "")).filter(Boolean).map((x) => (/^\d+(\.\d+)?$/.test(x) ? String(Number(x)) : x));
});

const SIGNED = /([$€£¥])?\s?(\d[\d,. ]*\d|\d)(?:\s?(%|percent\b|x\b|×))?/gi;
/** Numbers with what they count: "90%", "3x" and "$900" aren't the 90 of "90 days", a team of 3 or house number 900. */
const figuresIn = (s: string) => [...s.matchAll(SIGNED)].flatMap(([, money, n, after]) => {
  const all = numbersIn(n!);
  return all.map((x, i) => `${i === 0 ? (money ?? "") : ""}${x}${i < all.length - 1 || !after ? "" : /^[x×]/i.test(after) ? "x" : "%"}`);
});

/** Everything the AI was given, ready to look things up in. `has` finds a number anywhere, `counts` only with its own sign,
 *  and `proves` only one that has a sign. */
export function known(sources: string) {
  const words = ` ${plain(sources)} `;
  const numbers = new Set(numbersIn(sources));
  const figures = new Set(figuresIn(sources));
  const bare = (f: string) => /^[\d.,]+$/.test(f);
  return {
    says: (s: string) => { const p = plain(s); return !p || words.includes(` ${p} `); },
    has: (s: string) => numbersIn(s).every((n) => numbers.has(n)),
    counts: (s: string) => figuresIn(s).every((f) => figures.has(f) || (bare(f) && numbers.has(f))),
    proves: (s: string) => figuresIn(s).every((f) => !bare(f) && figures.has(f)),
  };
}
export type Known = ReturnType<typeof known>;

/** Takes out what must be true and isn't in what the agency gave us: results without a source, testimonials nobody said and
 *  people nobody named. A result whose number is only there with another meaning stays, and `unsure` lists it. */
export function honest(slides: Slide[], k: Known): Slide[] {
  return slides.map((s) => {
    if (s.layout === "numbers" || s.layout === "chart") return { ...s, items: s.items.filter((i) => i.value && numbersIn(i.value).length > 0 && k.has(i.value)) };
    if (s.layout === "quote") return k.says(s.text) ? { ...s, items: s.items.filter((i) => k.says(i.title)) } : { ...s, text: "", items: [] };
    if (s.layout === "team") return { ...s, items: s.items.filter((i) => i.title && k.says(i.title)) };
    return s;
  });
}

const CLAIM = /(?:[$€£¥]\s?\d[\d,.]*\d?\s?(?:[kKmM]\b|million|thousand)?|\d[\d,.]*\s?(?:%|percent\b|x\b)|\b\d[\d,.]{2,}\d\b|\b\d{3,}\b)/g;
/** Amounts, percentages and large numbers in the words that aren't in what the agency gave us, and every result that only
 *  matches a bare number there, for a person to check. */
export function unsure(slides: Slide[], k: Known): string[] {
  const shows = (s: Slide) => s.layout === "numbers" || s.layout === "chart";
  const results = slides.filter(shows).flatMap((s) => s.items.map((i) => i.value.trim()).filter((v) => numbersIn(v).length > 0 && !k.proves(v)));
  const all = slides.flatMap((s) => [s.heading, s.text, ...s.items.flatMap((i) => [i.title, i.text, ...(shows(s) ? [] : [i.value])])]);
  return [...new Set([...results, ...all.flatMap((t) => t.match(CLAIM) ?? []).map((c) => c.trim()).filter((c) => !k.counts(c))])].slice(0, 8);
}

/** The slides while they're still arriving. The last one isn't whole yet, so what must be proved waits until it is. */
export const soFar = (slides: Slide[], k: Known): Slide[] => [...honest(slides.slice(0, -1), k), ...slides.slice(-1).map((s) => (["numbers", "chart", "quote", "team"].includes(s.layout) ? { ...s, text: s.layout === "quote" ? "" : s.text, items: [] } : s))];

/** What was written before it was stopped, with the template's own slides after it. */
export function stoppedAt(written: Slide[], before: Slide[]): Slide[] {
  const whole = written.slice(0, -1);
  const used = new Set(whole.map((s) => s.id));
  return [...whole, ...before.filter((s) => !used.has(s.id))].slice(0, MOST_SLIDES);
}

const sizeOf = (s: Slide) => s.heading.length + s.text.length + s.items.reduce((n, i) => n + i.value.length + i.title.length + i.text.length, 0) + 12;
export const sizeAll = (slides: Slide[]) => slides.reduce((n, s) => n + sizeOf(s), 0);
/** The slides as they are after `n` letters, so words can appear at a steady pace however they arrive. */
export function upTo(slides: Slide[], n: number): Slide[] {
  const out: Slide[] = [];
  for (const s of slides) {
    if (n <= 0) break;
    if (sizeOf(s) <= n) { out.push(s); n -= sizeOf(s); continue; }
    const take = (t: string) => { const got = t.slice(0, Math.max(0, n)); n -= t.length; return got; };
    const heading = take(s.heading), body = take(s.text);
    const items: Item[] = [];
    for (const i of s.items) {
      if (n <= 0) break;
      const value = take(i.value), title = take(i.title);
      items.push({ ...i, value, title, text: take(i.text) });
    }
    out.push({ ...s, heading, text: body, items });
    n = 0;
  }
  return out;
}

/** A line of what happens on the server, as the page gets it. */
export type News =
  | { t: "start"; run: string }
  | { t: "read"; what: "client" | "notes" | "forms" | "meetings" | "website" | "brief"; n: number; name?: string }
  | { t: "website" }
  | { t: "thinking"; title: string }
  | { t: "again" }
  | { t: "slide"; i: number; slide: Slide }
  | { t: "done"; slides: Slide[]; title: string; reply: string; missing: string[]; figures: string[] }
  | { t: "stopped"; slides: Slide[] }
  | { t: "failed"; error: string };
