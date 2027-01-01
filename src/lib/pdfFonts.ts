import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFHexString, PDFOperator, PDFOperatorNames, radians, type PDFDocument, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { hasRtl, levelsOf, mirrored, visual } from "./bidi.ts";
import { unpackWoff } from "./woff.ts";

// The letters in a PDF. Inter comes in parts by alphabet; each run of text uses the first part that has its letters. What Inter
// hasn't got (Chinese, Japanese, Korean, Hebrew, Arabic, Hindi, signs and emoji) comes from Noto, and only the files needed are
// opened. Arabic and Hindi letters change shape beside each other: fontkit shapes them, and its result was compared with
// HarfBuzz, the engine of the browsers, over 160,000 words. What can't be printed is in letters.ts, and is said before sending.

const PARTS = ["latin", "latin-ext", "vietnamese", "cyrillic", "cyrillic-ext", "greek"];
// No swapped-in shapes ("+" beside a number, joined letters): the PDF only knows the width of the plain ones.
const PLAIN = Object.fromEntries(["calt", "liga", "clig", "rlig", "rclt", "ccmp", "locl"].map((f) => [f, false]));
/** Scripts whose letters change shape or carry marks, so a run is laid out as a whole. */
const SHAPED = new Set(["noto-sans-arabic", "noto-sans-hebrew", "noto-sans-devanagari"]);

type Weight = 400 | 600;
type Glyph = { id: number; advanceWidth: number };
type Laid = { glyphs: Glyph[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] };
type Kit = { characterSet: number[]; unitsPerEm: number; glyphForCodePoint: (c: number) => Glyph; layout: (text: string) => Laid };
export type Face = { font: PDFFont; has: Set<number>; kit: Kit; shaped: boolean; /** Its space is as wide as an emoji. */ wideSpace: boolean; widths: Map<string, number>; laid: Map<string, Laid> };

// fontkit's shaping of Hindi was compiled for a helper that modern JavaScript no longer needs. This is that helper, for the one
// kind of step it takes: each call goes on until it gives a value, or ends.
type Step = { prev: number; next: number; stop: () => unknown };
const engine = globalThis as { regeneratorRuntime?: unknown };
engine.regeneratorRuntime ??= {
  mark: <T>(f: T) => f,
  wrap: (run: (at: Step) => unknown) => {
    let over = false;
    const at: Step = { prev: 0, next: 0, stop: () => ((over = true), undefined) };
    const it = { next: () => (over ? { value: undefined, done: true } : ((value) => ({ value, done: over }))(run(at))), [Symbol.iterator]: () => it };
    return it;
  },
};

// A font cut down to the letters used keeps its shapes at even places only, while Noto's files pack them at odd ones too. Every
// shape is filled up to an even length, or those after it would come out empty.
type Subset = { glyf: Uint8Array[]; offset: number; _addGlyph: (id: number) => number };
const evenKit = {
  create: (bytes: Uint8Array) => {
    const font = fontkit.create(bytes) as unknown as { createSubset: () => Subset };
    const make = font.createSubset.bind(font);
    font.createSubset = () => {
      const subset = make();
      const addGlyph = subset._addGlyph.bind(subset);
      subset._addGlyph = (id) => {
        const n = addGlyph(id);
        const shape = subset.glyf[n]!;
        if (shape.length % 2) {
          // Its own kind of Buffer: fontkit brings one along and takes no other.
          const Own = shape.constructor as typeof Buffer;
          subset.glyf[n] = Own.concat([shape, Own.alloc(1)]);
          subset.offset++;
        }
        return n;
      };
      return subset;
    };
    return font;
  },
} as unknown as Parameters<PDFDocument["registerFontkit"]>[0];

const at = (family: string, name: string) => join(/* turbopackIgnore: true */ process.cwd(), "node_modules/@fontsource", family, name);
const ranges = new Map<string, Promise<{ part: string; spans: [number, number][] }[]>>();
/** Which file of a Noto font holds which letters. */
const partsOf = (family: string) => {
  const known = ranges.get(family);
  if (known) return known;
  const made = readFile(at(family, "unicode.json"), "utf8").then((raw) =>
    Object.entries(JSON.parse(raw) as Record<string, string>).map(([part, list]) => ({
      part: part.replace(/[[\]]/g, ""),
      spans: list.split(",").map((s): [number, number] => {
        const [a, b] = s.replace("U+", "").split("-");
        return [parseInt(a!, 16), parseInt(b ?? a!, 16)];
      }),
    })));
  ranges.set(family, made);
  made.catch(() => ranges.delete(family));
  return made;
};

/** Invisible marks that only steer how emoji look, or the line's direction. */
const HIDDEN = /[\u200b\u200e\u200f\u2060-\u2064\u202a-\u202e\u2066-\u2069\ufe00-\ufe0f\ufeff]|[\u{1f3fb}-\u{1f3ff}]/gu;
const clean = (text: string) => text.normalize("NFC").replace(/[\u202f\u2009]/g, "\u00a0").replace(/\t/g, "  ");

/** The fonts for a PDF: Inter's first part always, every other one only when `text` has letters of its own. */
export async function facesFor(pdf: PDFDocument, weight: Weight, text: string): Promise<Face[]> {
  pdf.registerFontkit(evenKit);
  const everything = new Set(`0123456789\u25a1${clean(text)}`);
  const faces: Face[] = [];
  const add = async (path: string, whole: boolean, shaped = false) => {
    const bytes = unpackWoff(await readFile(path));
    const kit = fontkit.create(bytes) as unknown as Kit;
    const has = new Set(kit.characterSet);
    if (faces.length && ![...everything].some((c) => has.has(c.codePointAt(0)!) && !faces.some((f) => f.has.has(c.codePointAt(0)!)))) return;
    faces.push({ font: await pdf.embedFont(bytes, { subset: !whole, ...(shaped ? {} : { features: PLAIN }) }), has, kit, shaped, wideSpace: has.has(32) && kit.glyphForCodePoint(32).advanceWidth > kit.unitsPerEm / 2, widths: new Map(), laid: new Map() });
  };
  for (const part of PARTS) await add(at("inter/files", `inter-${part}-${weight}-normal.woff`), true);
  const missing = () => [...everything].map((c) => c.codePointAt(0)!).filter((c) => c > 0x7f && !faces.some((f) => f.has.has(c)));
  if (!missing().length) return faces;
  // The same Chinese character is drawn a little differently in Japan and Korea. The text's own letters say where it's from.
  const east = /[\u3040-\u30ff\u31f0-\u31ff]/.test(text) ? ["noto-sans-jp", "noto-sans-sc", "noto-sans-tc", "noto-sans-kr"] : /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/.test(text) ? ["noto-sans-kr", "noto-sans-sc", "noto-sans-tc", "noto-sans-jp"] : ["noto-sans-sc", "noto-sans-tc", "noto-sans-jp", "noto-sans-kr"];
  for (const family of ["noto-sans-hebrew", "noto-sans-arabic", "noto-sans-devanagari", ...east, "noto-sans-symbols-2", "noto-emoji"])
    for (const { part, spans } of await partsOf(family)) {
      const left = missing();
      // Of the big fonts only the numbered pieces go into the image (next.config.ts).
      if ((east.includes(family) || family === "noto-emoji") && !/^\d+$/.test(part)) continue;
      if (!left.length) return faces;
      if (left.some((c) => spans.some(([a, b]) => c >= a && c <= b))) await add(at(`${family}/files`, `${family}-${part}-${family === "noto-sans-symbols-2" ? 400 : weight}-normal.woff`), false, SHAPED.has(family));
    }
  return faces;
}

// Marks on one letter are laid out in the order HarfBuzz uses, which isn't the one Unicode stores them in.
const ORDER: Record<string, number> = Object.fromEntries([
  ..."\u05c1\u05c2\u05bc\u05bf\u05b9\u05b1\u05b2\u05b3\u05b5\u05b6\u05b7\u05b8\u05b0\u05b4\u05bb\u05bd",
  ..."\u0651\u064b\u064c\u064d\u064e\u064f\u0650\u0652\u0670",
].map((c, i) => [c, i]));
ORDER["\u05ba"] = ORDER["\u05b9"]!;
ORDER["\u05c7"] = ORDER["\u05b8"]!;
const ordered = (text: string) => text.replace(/[\u05b0-\u05bd\u05bf\u05c1\u05c2\u05c7\u064b-\u0650\u0651\u0652\u0670]{2,}/g, (m) => [...m].sort((a, b) => ORDER[a]! - ORDER[b]!).join(""));

export type Words = { text: string; faces: Face[] }[];
type Run = { text: string; face: Face; level: number };

/** Text as runs that each use one font, in the order they're drawn. A letter no font has shows as a box, never as a
 *  different letter. */
export function textRuns(words: Words): Run[] {
  const chars = words.flatMap((w) => [...clean(w.text)].map((c) => ({ c, faces: w.faces })));
  const rtl = chars.some((x) => hasRtl(x.c));
  const levels = rtl ? levelsOf(chars.map((x) => x.c)) : null;
  const out: Run[] = [];
  chars.forEach(({ c, faces }, i) => {
    if (c.replace(HIDDEN, "") === "") return;
    const level = levels?.[i] ?? 0;
    const code = c.codePointAt(0)!;
    const last = out.at(-1);
    const near = last && last.level === level && faces.includes(last.face) ? last : null;
    // Joiners shape the letters beside them, and mean nothing elsewhere.
    if (c === "\u200c" || c === "\u200d") {
      if (near?.face.shaped) near.text += c;
      return;
    }
    // A space stays with the run it's in, and a letter goes back to a font as soon as its own has it.
    if (near && c === " " && near.face.has.has(32) && !near.face.wideSpace) return void (near.text += c);
    const face = faces.find((f) => f.has.has(code));
    const shown = face ? c : "\u25a1";
    const use = face ?? faces.find((f) => f.has.has(0x25a1)) ?? faces[0]!;
    // Written before its run is turned round, so a bracket on the right-to-left side is the other one.
    const put = level % 2 && !use.shaped ? mirrored(shown) : shown;
    if (near && near.face === use) near.text += put;
    else out.push({ text: put, face: use, level });
  });
  // Shaped runs come out of the font already turned round; the letters of a plain one are turned here.
  return visual(out).map((r) => (r.face.shaped ? { ...r, text: ordered(r.text) } : r.level % 2 ? { ...r, text: [...r.text].reverse().join("") } : r));
}

/** A shaped run as shapes, each with its place. */
export const laidOut = (r: Run): Laid => {
  const key = r.text;
  let laid = r.face.laid.get(key);
  if (!laid) r.face.laid.set(key, (laid = r.face.kit.layout(key)));
  return laid;
};
const widthOf = (r: Run): number => {
  const { kit, widths } = r.face;
  if (r.face.shaped) return laidOut(r).positions.reduce((n, p) => n + p.xAdvance, 0) / kit.unitsPerEm;
  let sum = 0;
  for (const c of r.text) {
    let w = widths.get(c);
    if (w === undefined) widths.set(c, (w = kit.glyphForCodePoint(c.codePointAt(0)!).advanceWidth / kit.unitsPerEm));
    sum += w;
  }
  return sum;
};
/** How wide a line is at size 1. */
export const wideOf = (words: Words) => textRuns(words).reduce((n, r) => n + widthOf(r), 0);

/** One line on a page, from its left end, turned by `turn` (in radians). */
export function drawLine(page: PDFPage, words: Words, { x, y, size, color, turn = 0 }: { x: number; y: number; size: number; color: RGB; turn?: number }) {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  let along = 0;
  for (const r of textRuns(words)) {
    const spot = (dx: number, dy = 0): [number, number] => [x + (along + dx) * cos - dy * sin, y + (along + dx) * sin + dy * cos];
    if (!r.face.shaped) {
      const [px, py] = spot(0);
      page.drawText(r.text, { x: px, y: py, size, font: r.face.font, color, ...(turn ? { rotate: radians(turn) } : {}) });
    } else {
      // Every shape at its own place: a mark sits where its letter wants it, which plain text in a PDF can't say.
      const { glyphs, positions } = laidOut(r);
      const hex = r.face.font.encodeText(r.text).asString();
      const key = page.node.newFontDictionary(r.face.font.name, r.face.font.ref);
      const scale = size / r.face.kit.unitsPerEm;
      const op = (name: PDFOperatorNames, ...args: (string | PDFHexString | typeof key)[]) => PDFOperator.of(name, args);
      const n = (v: number) => String(Math.round(v * 1e4) / 1e4);
      const ops = [op(PDFOperatorNames.PushGraphicsState), op(PDFOperatorNames.BeginText), op(PDFOperatorNames.NonStrokingColorRgb, n(color.red), n(color.green), n(color.blue)), op(PDFOperatorNames.SetFontAndSize, key, n(size))];
      let pen = 0;
      glyphs.forEach((_, i) => {
        const p = positions[i]!;
        const [px, py] = spot((pen + p.xOffset) * scale, p.yOffset * scale);
        ops.push(op(PDFOperatorNames.SetTextMatrix, n(cos), n(sin), n(-sin), n(cos), n(px), n(py)), op(PDFOperatorNames.ShowText, PDFHexString.of(hex.slice(i * 4, i * 4 + 4))));
        pen += p.xAdvance;
      });
      page.pushOperators(...ops, op(PDFOperatorNames.EndText), op(PDFOperatorNames.PopGraphicsState));
    }
    along += widthOf(r) * size;
  }
}

// Chinese and Japanese have no spaces, so a line may end between any two of their letters, but never before a closing mark
// or after an opening one.
const EAST = /[\u2e80-\u2fff\u3001-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff01-\uffee\u{20000}-\u{323af}]/u;
const OPENS = new Set("\u3008\u300a\u300c\u300e\u3010\u3014\u3016\u3018\uff08\uff3b\uff5b([{\u201c\u2018");
const CLOSES = new Set("\u3001\u3002\u3009\u300b\u300d\u300f\u3011\u3015\u3017\u3019\u3005\u30fb\u30fc\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087\u308e\u30a1\u30a3\u30a5\u30a7\u30a9\u30c3\u30e3\u30e5\u30e7\u30ee\uff01\uff09\uff0c\uff0e\uff1a\uff1b\uff1f\uff3d\uff5d)]},.:;!?%\u201d\u2019");
/** A word in the pieces a line may end between. Most words are one piece. */
export function pieces(word: string): string[] {
  if (!EAST.test(word)) return [word];
  const out: string[] = [];
  let before = "";
  for (const c of letters(word)) {
    const cut = before && (EAST.test(before) || EAST.test(c)) && !CLOSES.has(c) && !OPENS.has(before);
    if (cut || !before) out.push(c);
    else out[out.length - 1] += c;
    before = c;
  }
  return out;
}

/** The letters of a word as a reader counts them, so a mark never leaves its letter when a long word is broken. */
const parts = new Intl.Segmenter("en", { granularity: "grapheme" });
export const letters = (text: string) => (/^[\x20-\x7e]*$/.test(text) ? [...text] : [...parts.segment(text)].map((s) => s.segment));
