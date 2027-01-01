import { PDFDocument, rgb } from "pdf-lib";
import { hasRtl, startsRtl } from "./bidi.ts";
import { formatMoney } from "./books/money.ts";
import type { Look } from "./brand.ts";
import { drawLine, facesFor, letters, pieces, wideOf } from "./pdfFonts.ts";

// The paper a quote and an invoice are drawn on: the agency's name on top, and text that wraps onto new lines and pages,
// nothing is cut off. A paragraph that starts in Hebrew or Arabic is read from the right, so it starts at the right edge.

const PAGE: [number, number] = [612, 792];
const EDGE = 54;
const RIGHT = PAGE[0] - EDGE;
export const WIDTH = RIGHT - EDGE;
export const AMOUNT = 110;
export const [INK, MUTED, LINE] = [0.2, 0.4, 0.86].map((n) => rgb(n, n, n));
type Weight = 400 | 600;

/** `all` is everything that will be written, to know which alphabets are needed. `name` is "Quote 1001". */
export async function openSheet(all: unknown, { name, title, agency, logo, currency, look }: { name: string; title: string; agency: string; logo: string | null; currency: string; look?: Look | null }) {
  const pdf = await PDFDocument.create();
  const everything = JSON.stringify(all);
  const faces = { 400: await facesFor(pdf, 400, everything), 600: await facesFor(pdf, 600, everything) };
  type Bit = { text: string; w: Weight };
  const wideBits = (bits: Bit[], size: number) => wideOf(bits.map((b) => ({ text: b.text, faces: faces[b.w] }))) * size;
  const wide = (text: string, size: number, w: Weight) => wideBits([{ text, w }], size);
  // A line cut out of a paragraph keeps the paragraph's direction, whatever letter it happens to start with.
  const RIGHT_MARK = "\u200f";
  const LEFT_MARK = "\u200e";
  const wayOf = (para: string) => (!hasRtl(para) ? "" : startsRtl(para) ? RIGHT_MARK : LEFT_MARK);
  const join = (bits: Bit[]) => bits.map((b) => b.text).join("");
  /** Words, each made of pieces of one weight, on as many lines as they need. */
  const wrapBits = (words: Bit[][], size: number, room: number): Bit[][] => {
    const lines: Bit[][] = [[]];
    const grow = (line: Bit[], more: Bit[]) => {
      const out = [...line];
      for (const b of more) {
        const last = out.at(-1);
        if (last?.w === b.w) out[out.length - 1] = { text: last.text + b.text, w: b.w };
        else out.push(b);
      }
      return out;
    };
    words.forEach((word, i) => {
      // Chinese and Japanese break between letters, so their "word" goes on where the line ends.
      const whole = join(word);
      const weights = word.flatMap((b) => Array.from({ length: b.text.length }, () => b.w));
      let spot = 0;
      const cuts = pieces(whole).map((piece) => {
        const cut: Bit[] = [];
        for (const c of piece.split("")) {
          const w = weights[spot++]!;
          if (cut.at(-1)?.w === w) cut.at(-1)!.text += c;
          else cut.push({ text: c, w });
        }
        return cut;
      });
      cuts.forEach((cut, k) => {
        const now = lines.at(-1)!;
        const next = grow(now, [...(i && !k && now.length ? [{ text: " ", w: cut[0]?.w ?? now.at(-1)!.w }] : []), ...cut]);
        if (wideBits(next, size) <= room) return void (lines[lines.length - 1] = next);
        if (wideBits(cut, size) <= room) return void lines.push(cut);
        if (now.length) lines.push([]);
        // A word longer than the line breaks where it must.
        for (const b of cut)
          for (const c of letters(b.text)) {
            const more = grow(lines.at(-1)!, [{ text: c, w: b.w }]);
            if (lines.at(-1)!.length && wideBits(more, size) > room) lines.push([{ text: c, w: b.w }]);
            else lines[lines.length - 1] = more;
          }
      });
    });
    return lines;
  };
  const wrap = (text: string, size: number, w: Weight, room: number) =>
    text.split(/\r?\n/).flatMap((para) => {
      const way = wayOf(para);
      return wrapBits(para.split(" ").map((t) => (t ? [{ text: t, w }] : [])), size, room).map((l) => way + join(l));
    });

  let page = pdf.addPage(PAGE);
  let y = PAGE[1] - EDGE;
  const need = (h: number) => {
    if (y - h >= EDGE) return;
    page = pdf.addPage(PAGE);
    y = PAGE[1] - EDGE;
  };
  const putBits = (bits: Bit[], x: number, size: number, color = INK) => drawLine(page, bits.map((b) => ({ text: b.text, faces: faces[b.w] })), { x, y, size, color });
  const put = (text: string, x: number, size: number, w: Weight, color = INK, right = false) => putBits([{ text, w }], right ? x - wide(text, size, w) : x, size, color);
  /** A wrapped line in a column: a line read from the right ends at the column's right edge. */
  const putLine = (line: string, x: number, room: number, size: number, w: Weight, color = INK) => (line.startsWith(RIGHT_MARK) ? put(line, x + room, size, w, color, true) : put(line, x, size, w, color));
  const block = (text: string, size: number, w: Weight, color = INK, room = WIDTH) => {
    for (const l of wrap(text, size, w, room)) {
      need(size * 1.5);
      y -= size * 1.5;
      putLine(l, EDGE, room, size, w, color);
    }
  };
  /** Text with some words bold, `indent` from the left. */
  const rich = (spans: { text: string; bold: boolean }[], size: number, { indent = 0, bold = false, mark = "" } = {}) => {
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
    let first = true;
    for (const words of paras) {
      const way = wayOf(words.map(join).join(" "));
      for (const line of wrapBits(words, size, room)) {
        need(size * 1.5);
        y -= size * 1.5;
        const bits: Bit[] = way ? [{ text: way, w: 400 }, ...line] : line;
        const right = way === RIGHT_MARK;
        if (first && mark) put(mark, right ? RIGHT - indent + 12 : EDGE + indent - 12, size, 400, INK, right);
        first = false;
        putBits(bits, right ? RIGHT - indent - wideBits(bits, size) : EDGE + indent, size);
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
  /** A picture on the left, at most this wide and high. False when it can't be read, which never stops the document. */
  const picture = async (bytes: Uint8Array, w: number, h: number): Promise<boolean> => {
    const img = await (bytes[0] === 0xff ? pdf.embedJpg(bytes) : pdf.embedPng(bytes)).catch(() => null);
    if (!img?.width || !img.height) return false;
    const s = Math.min(w / img.width, h / img.height, 1);
    need(img.height * s + 6);
    y -= img.height * s + 6;
    page.drawImage(img, { x: EDGE, y, width: img.width * s, height: img.height * s });
    return true;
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
      all.forEach((c, k) => c[i] && putLine(c[i]!.text, EDGE + k * (room + 24), room, 10, c[i]!.w, c[i]!.color));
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
      putLine(n, EDGE, WIDTH - AMOUNT, 10.5, 600, extra ? MUTED : INK);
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
  const img = logo ? await pdf.embedPng(logo).catch(() => null) : null;
  if (img) {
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
  for (const l of img && look?.wide ? [] : wrap(agency, 12, 600, WIDTH - 90 - beside)) {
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
