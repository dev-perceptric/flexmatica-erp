import "server-only";
import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import { formatMoney } from "./books/money";
import type { LiveQuote } from "./openQuote";
import { box, startWords, stayWords, type Every } from "./quotes";
import { unpackWoff } from "./woff";

// A quote as a PDF: the same boxes and totals as the client's page. Long text wraps onto new lines and pages, so
// nothing is cut off. Inter comes in parts by alphabet; each run of text uses the first part that has its letters.

const PAGE: [number, number] = [612, 792];
const EDGE = 54;
const RIGHT = PAGE[0] - EDGE;
const WIDTH = RIGHT - EDGE;
const AMOUNT = 110;
const [INK, MUTED, LINE] = [0.2, 0.4, 0.86].map((n) => rgb(n, n, n));
const PARTS = ["latin", "latin-ext", "vietnamese", "cyrillic", "cyrillic-ext", "greek"];

// No swapped-in shapes ("+" beside a number, joined letters): the PDF only knows the width of the plain ones.
const PLAIN = Object.fromEntries(["calt", "liga", "clig", "rlig", "rclt", "ccmp", "locl"].map((f) => [f, false]));

type Face = { font: PDFFont; has: Set<number> };
type Weight = 400 | 600;
const file = (part: string, weight: Weight) => readFile(join(process.cwd(), "node_modules/@fontsource/inter/files", `inter-${part}-${weight}-normal.woff`));

export async function quotePdf(q: LiveQuote): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const everything = new Set(`0123456789${JSON.stringify(q)}`);
  const load = async (weight: Weight): Promise<Face[]> => {
    const faces: Face[] = [];
    for (const part of PARTS) {
      const bytes = unpackWoff(await file(part, weight));
      const has = new Set(fontkit.create(bytes).characterSet);
      // The first is always there; the others only when something needs them.
      if (!faces.length || [...everything].some((c) => has.has(c.codePointAt(0)!) && !faces.some((f) => f.has.has(c.codePointAt(0)!)))) faces.push({ font: await pdf.embedFont(bytes, { subset: false, features: PLAIN }), has });
    }
    return faces;
  };
  const faces = { 400: await load(400), 600: await load(600) };

  /** Text as runs that each use one font. A letter no font has shows as a box, never as a different letter. */
  const runs = (text: string, w: Weight) => {
    const out: { text: string; font: PDFFont }[] = [];
    for (const c of text.normalize("NFC").replace(/[\u202f\u2009]/g, "\u00a0").replace(/\t/g, "  ")) {
      const face = faces[w].find((f) => f.has.has(c.codePointAt(0)!));
      const font = face?.font ?? faces[w][0]!.font;
      const last = out.at(-1);
      if (last && (last.font === font || c === " ")) last.text += face ? c : "\u25a1";
      else out.push({ text: face ? c : "\u25a1", font });
    }
    return out;
  };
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
  const rule = () => {
    y -= 8;
    page.drawLine({ start: { x: EDGE, y }, end: { x: RIGHT, y }, thickness: 0.7, color: LINE });
  };
  const money = (n: number) => formatMoney(n, q.currency);

  pdf.setTitle(`Quote ${q.number}: ${q.title}`);
  pdf.setAuthor(q.agency);
  let beside = 0;
  let under = y;
  if (q.logo) {
    const img = await pdf.embedPng(q.logo);
    const s = Math.min(150 / img.width, 34 / img.height, 1);
    // The name sits beside the logo, level with its middle.
    beside = img.width * s + 10;
    page.drawImage(img, { x: EDGE, y: y - img.height * s, width: img.width * s, height: img.height * s });
    y -= Math.max(0, img.height * s - 18) / 2;
    under = PAGE[1] - EDGE - img.height * s;
  }
  y -= 13;
  put(`Quote ${q.number}`, RIGHT, 10, 400, MUTED, true);
  y += 18;
  for (const l of wrap(q.agency, 12, 600, WIDTH - 90 - beside)) {
    y -= 18;
    put(l, EDGE + beside, 12, 600);
  }
  y = Math.min(y, under);
  y -= 22;
  block(`For ${q.client}`, 10, 400, MUTED);
  y -= 2;
  block(q.title, 20, 600);
  if (q.intro.trim()) {
    y -= 6;
    block(q.intro.trim(), 10.5, 400);
  }

  const lines = q.state === "signed" ? q.lines.filter((l) => !l.optional || l.picked) : q.lines;
  const section = (title: string, every: Every) => {
    const mine = lines.filter((l) => l.every === every).sort((a, b) => Number(a.optional) - Number(b.optional));
    if (!mine.length) return;
    y -= 20;
    need(80);
    block(title, 12, 600);
    rule();
    for (const l of mine) {
      need(34);
      y -= 5;
      const extra = l.optional && !l.picked;
      const names = wrap(l.name + (extra ? " (optional, not included)" : ""), 10.5, 600, WIDTH - AMOUNT);
      names.forEach((n, i) => {
        need(16);
        y -= 16;
        put(n, EDGE, 10.5, 600, extra ? MUTED : INK);
        if (!i) put((extra ? "+" : "") + money(l.qty * l.price), RIGHT, 10.5, 400, extra ? MUTED : INK, true);
      });
      if (l.qty > 1) block(`${l.qty} × ${money(l.price)}`, 9.5, 400, MUTED);
      if (l.description.trim()) block(l.description.trim(), 9.5, 400, MUTED, WIDTH - AMOUNT);
      rule();
    }
    const sum = box(lines, every, q.tax_bp);
    const row = (label: string, value: string, strong = false) => {
      need(18);
      y -= 18;
      put(label, EDGE, strong ? 11.5 : 10, strong ? 600 : 400, strong ? INK : MUTED);
      put(value, RIGHT, strong ? 11.5 : 10, strong ? 600 : 400, strong ? INK : MUTED, true);
    };
    if (sum.tax) {
      row("Subtotal", money(sum.subtotal));
      row(`Tax ${q.tax_bp / 100}%`, money(sum.tax));
    }
    row(every === "month" ? "Every month" : "Once", money(sum.total), true);
  };
  section("Billed every month", "month");
  section("Billed once", "once");

  // Plain calendar days, so no time zone can move them.
  const date = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
  y -= 18;
  if (lines.some((l) => l.every === "month")) {
    block(`First monthly charge: ${startWords(q.starts)}`, 10, 400);
    block(`Shortest stay: ${stayWords(q.min_months)}`, 10, 400);
  }
  if (q.state === "open") block(`Good until: ${date(q.expires_on)}`, 10, 400);
  if (q.terms.trim()) {
    y -= 20;
    need(60);
    block("Service agreement", 12, 600);
    y -= 2;
    block(q.terms.trim(), 9.5, 400);
  }
  if (q.signed_by && q.signed_on) {
    y -= 18;
    need(48);
    block(`Signed by ${q.signed_by}`, 12, 600);
    block(`${date(q.signed_on)}, for ${q.client}`, 10, 400, MUTED);
    block(q.agree, 10, 400, MUTED);
  }
  // A page on its own still says which quote it belongs to.
  const pages = pdf.getPages();
  if (pages.length > 1)
    pages.forEach((p, i) => {
      page = p;
      y = 30;
      put(`Quote ${q.number}`, EDGE, 9, 400, MUTED);
      put(`Page ${i + 1} of ${pages.length}`, RIGHT, 9, 400, MUTED, true);
    });
  return pdf.save();
}
