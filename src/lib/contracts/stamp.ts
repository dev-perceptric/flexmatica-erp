import { degrees, PDFDocument, rgb, type PDFPage } from "pdf-lib";
import { hasRtl, startsRtl } from "../bidi.ts";
import { drawLine, facesFor, letters, pieces, wideOf } from "../pdfFonts.ts";
import { stampFrame, turn, type PageBox } from "./fields.ts";
import { flattenForm } from "./flatten.ts";
import { shownIn, type Mark, type Second, type Sent } from "./place.ts";

// Puts what was filled in and signed onto the contract's own pages, from Omniscient, our own CRM. The file itself is only
// read: the copy that comes out has the values on it.

const INK = rgb(0.1, 0.1, 0.1);
const PNG = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;
export const UNREADABLE = "(signature image unreadable)";

/** A signature's picture, or null when it can't be read. */
export async function pictureOf(doc: PDFDocument, mark: string) {
  const png = PNG.exec(mark)?.[1];
  const img = png ? await doc.embedPng(Buffer.from(png, "base64")).catch(() => null) : null;
  return img && img.width > 0 && img.height > 0 ? img : null;
}

const pageBox = (page: PDFPage): PageBox => {
  const b = page.getCropBox();
  return { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height, rotate: turn(page.getRotation().angle) };
};

export async function stampContract(file: Uint8Array, c: Sent, me: Mark, signed: boolean, second?: Second | null): Promise<PDFDocument> {
  const doc = await PDFDocument.load(file, { updateMetadata: false });
  // Files saved since upload.ts does this itself have no fields left.
  const { bare } = await flattenForm(doc);
  const put = (c.fields ?? []).map((f) => ({ f, value: shownIn(f, c, me, signed, second) })).filter((x) => x.value);
  const names = [c.signer?.name, me.name, second?.name].filter(Boolean).join(" ");
  const faces = await facesFor(doc, 400, [...put.filter((x) => !x.value.startsWith("data:")).map((x) => x.value), ...bare.map((b) => b.text), names, UNREADABLE].join(" "));
  const measure = (text: string, size: number) => wideOf([{ text, faces }]) * size;
  const pages = doc.getPages();
  type At = (dx: number, dy: number) => { x: number; y: number };
  const write = (page: PDFPage, text: string, b: { width: number; height: number }, at: At, turn = 0) => {
    const { size, lines } = fit(text, measure, b.width - 4, b.height);
    const step = size * 1.2;
    const way = !hasRtl(text) ? "" : startsRtl(text) ? "\u200f" : "\u200e";
    lines.forEach((line, i) => {
      const y = (b.height + lines.length * step) / 2 - (i + 1) * step + size * 0.28;
      drawLine(page, [{ text: way + line, faces }], { ...at(way === "\u200f" ? b.width - 2 - measure(line, size) : 2, y), size, color: INK, turn });
    });
  };
  for (const { page, rect, text } of bare) write(page, text, rect, (dx, dy) => ({ x: rect.x + dx, y: rect.y + dy }));
  for (const { f, value } of put) {
    const page = pages[f.page - 1];
    if (!page) continue;
    const box = stampFrame(pageBox(page), f);
    const rad = (box.rotate * Math.PI) / 180;
    const at: At = (dx, dy) => ({ x: box.x + dx * Math.cos(rad) - dy * Math.sin(rad), y: box.y + dx * Math.sin(rad) + dy * Math.cos(rad) });
    if (value.startsWith("data:")) {
      // One broken picture never costs anyone the whole signed copy: the typed name stands in for it, and says so.
      const img = await pictureOf(doc, value);
      if (!img) {
        const who = f.who === "agency" ? c.signer?.name : f.who === "second" ? second?.name : me.name;
        write(page, `${who ?? ""} ${UNREADABLE}`, box, at, rad);
        continue;
      }
      const s = Math.min((box.width - 4) / img.width, (box.height - 2) / img.height);
      page.drawImage(img, { ...at(2, 1), width: img.width * s, height: img.height * s, rotate: degrees(box.rotate) });
    } else if (f.kind === "checkbox") {
      const [w, h] = [box.width, box.height];
      page.drawLine({ start: at(w * 0.2, h * 0.5), end: at(w * 0.42, h * 0.25), thickness: 1.4, color: INK });
      page.drawLine({ start: at(w * 0.42, h * 0.25), end: at(w * 0.82, h * 0.78), thickness: 1.4, color: INK });
    } else write(page, value, box, at, rad);
  }
  return doc;
}

/** Words as large as their box takes, up to 11 points, on more lines only when they must. */
export function fit(text: string, measure: (t: string, size: number) => number, w: number, h: number): { size: number; lines: string[] } {
  const clean = text.replace(/\s+/g, " ").trim();
  const top = Math.min(11, h * 0.75);
  for (let size = top; size >= Math.min(7, top); size -= 0.5) if (measure(clean, size) <= w) return { size, lines: [clean] };
  for (let size = Math.min(9, top); ; size -= 0.5) {
    const lines: string[] = [""];
    for (const word of clean.split(" "))
      pieces(word).forEach((part, k) => {
        const next = lines.at(-1) ? `${lines.at(-1)}${k ? "" : " "}${part}` : part;
        if (measure(next, size) <= w) lines[lines.length - 1] = next;
        else {
          if (lines.at(-1)) lines.push("");
          for (const ch of letters(part)) {
            if (lines.at(-1) && measure(lines.at(-1)! + ch, size) > w) lines.push("");
            lines[lines.length - 1] += ch;
          }
        }
      });
    if (lines.length * size * 1.2 <= h || size <= 3) return { size, lines };
  }
}
