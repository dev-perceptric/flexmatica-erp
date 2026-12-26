import "server-only";
import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import { formatMoney } from "./books/money";
import type { Look } from "./brand";
import { unpackWoff } from "./woff";

// The paper a quote and an invoice are drawn on: the agency's name on top, and text that wraps onto new lines and pages,
// nothing is cut off. Inter comes in parts by alphabet; each run of text uses the first part that has its letters.

const PAGE: [number, number] = [612, 792];
const EDGE = 54;
const RIGHT = PAGE[0] - EDGE;
export const WIDTH = RIGHT - EDGE;
export const AMOUNT = 110;
export const [INK, MUTED, LINE] = [0.2, 0.4, 0.86].map((n) => rgb(n, n, n));
const PARTS = ["latin", "latin-ext", "vietnamese", "cyrillic", "cyrillic-ext", "greek"];

// No swapped-in shapes ("+" beside a number, joined letters): the PDF only knows the width of the plain ones.
const PLAIN = Object.fromEntries(["calt", "liga", "clig", "rlig", "rclt", "ccmp", "locl"].map((f) => [f, false]));

export type Face = { font: PDFFont; has: Set<number> };
type Weight = 400 | 600;
const file = (part: string, weight: Weight) => readFile(join(process.cwd(), "node_modules/@fontsource/inter/files", `inter-${part}-${weight}-normal.woff`));

/** Inter for a PDF: the first part always, the others only when `text` has letters of theirs. */
export async function interFaces(pdf: PDFDocument, weight: Weight, text: string): Promise<Face[]> {
  const everything = new Set(`0123456789${text}`);
  const faces: Face[] = [];
  for (const part of PARTS) {
    const bytes = unpackWoff(await file(part, weight));
    const has = new Set(fontkit.create(bytes).characterSet);
    if (!faces.length || [...everything].some((c) => has.has(c.codePointAt(0)!) && !faces.some((f) => f.has.has(c.codePointAt(0)!)))) faces.push({ font: await pdf.embedFont(bytes, { subset: false, features: PLAIN }), has });
  }
  return faces;
}

/** Text as runs that each use one font. A letter no font has shows as a box, never as a different letter. */
export function textRuns(text: string, faces: Face[]) {
  const out: { text: string; font: PDFFont }[] = [];
  for (const c of text.normalize("NFC").replace(/[\u202f\u2009]/g, "\u00a0").replace(/\t/g, "  ")) {
    const face = faces.find((f) => f.has.has(c.codePointAt(0)!));
    const font = face?.font ?? faces[0]!.font;
    const last = out.at(-1);
    if (last && (last.font === font || c === " ")) last.text += face ? c : "\u25a1";
    else out.push({ text: face ? c : "\u25a1", font });
  }
  return out;
}

/** `all` is everything that will be written, to know which alphabets are needed. `name` is "Quote 1001". */
export async function openSheet(all: unknown, { name, title, agency, logo, currency, look }: { name: string; title: string; agency: string; logo: string | null; currency: string; look?: Look | null }) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const everything = JSON.stringify(all);
  const faces = { 400: await interFaces(pdf, 400, everything), 600: await interFaces(pdf, 600, everything) };
  const runs = (text: string, w: Weight) => textRuns(text, faces[w]);
  const wide = (text: string, size: number, w: Weight) => runs(text, w).reduce((n, r) => n + r.font.widthOfTextAtSize(r.text, size), 0);
  const wrap = (text: string, size: number, w: Weight, room: number) =>
    text.split(/\r?\n/).flatMap((para) => {
      const lines = [""];
      for (const word of para.split(" ")) {
        const now = lines.at(-1)!;
        const next = now ? `${now} ${word}` : word;
        if (wide(next, size, w) <= room) lines[lines.length - 1] = next;
        else {
          if (now) lines.push("");
          // A word longer than the line breaks where it must.
          for (const c of word) {
            if (wide(lines.at(-1)! + c, size, w) > room) lines.push("");
            lines[lines.length - 1] += c;
          }
        }
      }
      return lines;
    });

  let page = pdf.addPage(PAGE);
  let y = PAGE[1] - EDGE;
  const need = (h: number) => {
    if (y - h >= EDGE) return;
    page = pdf.addPage(PAGE);
    y = PAGE[1] - EDGE;
  };
  const put = (text: string, x: number, size: number, w: Weight, color = INK, right = false) => {
    let at = right ? x - wide(text, size, w) : x;
    for (const r of runs(text, w)) {
      page.drawText(r.text, { x: at, y, size, font: r.font, color });
      at += r.font.widthOfTextAtSize(r.text, size);
    }
  };
  const block = (text: string, size: number, w: Weight, color = INK, room = WIDTH) => {
    for (const l of wrap(text, size, w, room)) {
      need(size * 1.5);
      y -= size * 1.5;
      put(l, EDGE, size, w, color);
    }
  };
  /** Text with some words bold, `indent` from the left. */
  const rich = (spans: { text: string; bold: boolean }[], size: number, { indent = 0, bold = false, mark = "" } = {}) => {
    type Bit = { text: string; w: Weight };
    // Words, each made of pieces of one weight, so "**A**greement" stays one word.
    const paras: Bit[][][] = [[[]]];
    for (const s of spans)
      for (const c of s.text.replace(/\r\n?/g, "\n")) {
        const words = paras.at(-1)!;
        if (c === "\n") paras.push([[]]);
        else if (c === " ") words.push([]);
        else {
          const word = words.at(-1)!;
          const w: Weight = s.bold || bold ? 600 : 400;
          if (word.at(-1)?.w === w) word.at(-1)!.text += c;
          else word.push({ text: c, w });
        }
      }
    const room = WIDTH - indent;
    const long = (word: Bit[]) => word.reduce((n, b) => n + wide(b.text, size, b.w), 0);
    const space = wide(" ", size, 400);
    let first = true;
    for (const words of paras) {
      const lines: Bit[][][] = [[]];
      let used = 0;
      for (const word of words) {
        // A word longer than the line breaks where it must.
        const parts = long(word) <= room ? [word] : word.flatMap((b) => wrap(b.text, size, b.w, room).filter(Boolean).map((text) => [{ text, w: b.w }]));
        for (const part of parts) {
          const next = used + (lines.at(-1)!.length ? space : 0) + long(part);
          if (lines.at(-1)!.length && next > room) lines.push([]);
          used = lines.at(-1)!.length ? next : long(part);
          lines.at(-1)!.push(part);
        }
      }
      for (const line of lines) {
        need(size * 1.5);
        y -= size * 1.5;
        if (first && mark) put(mark, EDGE + indent - 12, size, 400);
        first = false;
        let x = EDGE + indent;
        for (const word of line) {
          for (const b of word) {
            put(b.text, x, size, b.w);
            x += wide(b.text, size, b.w);
          }
          x += space;
        }
      }
    }
  };
  const rule = () => {
    y -= 8;
    page.drawLine({ start: { x: EDGE, y }, end: { x: RIGHT, y }, thickness: 0.7, color: LINE });
  };
  const gap = (n: number) => {
    y -= n;
  };
  /** A picture on the left, at most this wide and high. */
  const picture = async (bytes: Uint8Array, w: number, h: number) => {
    const img = await (bytes[0] === 0xff ? pdf.embedJpg(bytes) : pdf.embedPng(bytes));
    const s = Math.min(w / img.width, h / img.height, 1);
    need(img.height * s + 6);
    y -= img.height * s + 6;
    page.drawImage(img, { x: EDGE, y, width: img.width * s, height: img.height * s });
  };
  const newPage = () => need(PAGE[1]);
  const money = (n: number) => formatMoney(n, currency);
  /** A name on the left and a sum on the right. */
  const row = (label: string, value: string, strong = false) => {
    need(18);
    y -= 18;
    put(label, EDGE, strong ? 11.5 : 10, strong ? 600 : 400, strong ? INK : MUTED);
    put(value, RIGHT, strong ? 11.5 : 10, strong ? 600 : 400, strong ? INK : MUTED, true);
  };
  /** Two short texts beside each other, each under its label. */
  const columns = (sides: { label: string; name: string; lines: string[] }[]) => {
    const room = (WIDTH - 24) / 2;
    const all = sides.map((s) => [{ text: s.label, w: 400 as Weight, color: MUTED }, ...wrap(s.name, 10, 600, room).map((text) => ({ text, w: 600 as Weight, color: INK })), ...s.lines.flatMap((l) => wrap(l, 10, 400, room)).map((text) => ({ text, w: 400 as Weight, color: INK }))]);
    for (let i = 0; i < Math.max(...all.map((c) => c.length)); i++) {
      need(15);
      y -= 15;
      all.forEach((c, k) => c[i] && put(c[i]!.text, EDGE + k * (room + 24), 10, c[i]!.w, c[i]!.color));
    }
  };
  /** One service with its price. */
  const service = (l: { name: string; description: string; qty: number; price: number }, extra = false, from = false) => {
    need(34);
    y -= 5;
    const names = wrap(l.name + (extra ? " (optional, not included)" : ""), 10.5, 600, WIDTH - AMOUNT);
    names.forEach((n, i) => {
      need(16);
      y -= 16;
      put(n, EDGE, 10.5, 600, extra ? MUTED : INK);
      if (!i) put((extra ? "+" : "") + (from ? "From " : "") + money(l.qty * l.price), RIGHT, 10.5, 400, extra ? MUTED : INK, true);
    });
    if (l.qty > 1) block(`${l.qty} × ${money(l.price)}`, 9.5, 400, MUTED);
    if (l.description.trim()) block(l.description.trim(), 9.5, 400, MUTED, WIDTH - AMOUNT);
    rule();
  };

  if (look) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(look.colors.primary.slice(i, i + 2), 16) / 255) as [number, number, number];
    page.drawRectangle({ x: 0, y: PAGE[1] - 8, width: PAGE[0], height: 8, color: rgb(r, g, b) });
  }
  pdf.setTitle(title);
  pdf.setAuthor(agency);
  let beside = 0;
  let under = y;
  if (logo) {
    const img = await pdf.embedPng(logo);
    const s = Math.min(150 / img.width, 34 / img.height, 1);
    // The name sits beside the logo, level with its middle.
    beside = img.width * s + 10;
    page.drawImage(img, { x: EDGE, y: y - img.height * s, width: img.width * s, height: img.height * s });
    y -= Math.max(0, img.height * s - 18) / 2;
    under = PAGE[1] - EDGE - img.height * s;
  }
  y -= 13;
  put(name, RIGHT, 10, 400, MUTED, true);
  y += 18;
  for (const l of logo && look?.wide ? [] : wrap(agency, 12, 600, WIDTH - 90 - beside)) {
    y -= 18;
    put(l, EDGE + beside, 12, 600);
  }
  y = Math.min(y, under);
  const done = () => {
    // A page on its own still says what it belongs to.
    const pages = pdf.getPages();
    if (pages.length > 1)
      pages.forEach((p, i) => {
        page = p;
        y = 30;
        put(name, EDGE, 9, 400, MUTED);
        put(`Page ${i + 1} of ${pages.length}`, RIGHT, 9, 400, MUTED, true);
      });
    return pdf.save();
  };
  return { need, gap, block, rich, picture, newPage, rule, row, columns, service, money, done };
}

export type Sheet = Awaited<ReturnType<typeof openSheet>>;

// Plain calendar days, so no time zone can move them.
export const pdfDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
