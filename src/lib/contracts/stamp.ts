import "server-only";
import fontkit from "@pdf-lib/fontkit";
import { degrees, PDFArray, PDFDict, PDFDocument, PDFName, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { interFaces, textRuns, type Face } from "../pdfSheet";
import { stampFrame, turn, type PageBox } from "./fields";
import { shownIn, type Sent } from "./place";

// Puts what was filled in and signed onto the contract's own pages, from Omniscient, our own CRM. The file itself is only
// read: the copy that comes out has the values on it.

const INK = rgb(0.1, 0.1, 0.1);
const PNG = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;

const pageBox = (page: PDFPage): PageBox => {
  const b = page.getCropBox();
  return { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height, rotate: turn(page.getRotation().angle) };
};

/** The PDF's own form fields become part of the page, so nothing is drawn under one. */
function flatten(doc: PDFDocument) {
  if (!doc.catalog.has(PDFName.of("AcroForm"))) return;
  try {
    doc.getForm().flatten();
  } catch {
    for (const page of doc.getPages()) {
      const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
      if (!annots) continue;
      const keep = annots.asArray().filter((ref) => doc.context.lookupMaybe(ref, PDFDict)?.get(PDFName.of("Subtype"))?.toString() !== "/Widget");
      page.node.set(PDFName.of("Annots"), doc.context.obj(keep));
    }
    doc.catalog.delete(PDFName.of("AcroForm"));
  }
}

export async function stampContract(file: Uint8Array, c: Sent, me: { name: string; mark: string | null; initials: string | null }, signed: boolean): Promise<PDFDocument> {
  const doc = await PDFDocument.load(file, { updateMetadata: false });
  doc.registerFontkit(fontkit);
  flatten(doc);
  const put = (c.fields ?? []).map((f) => ({ f, value: shownIn(f, c, me, signed) })).filter((x) => x.value);
  const words = put.filter((x) => !x.value.startsWith("data:")).map((x) => x.value);
  const faces: Face[] = await interFaces(doc, 400, words.join(" "));
  const wide = (text: string, size: number) => textRuns(text, faces).reduce((n, r) => n + r.font.widthOfTextAtSize(r.text, size), 0);
  const pages = doc.getPages();
  for (const { f, value } of put) {
    const page = pages[f.page - 1];
    if (!page) continue;
    const box = stampFrame(pageBox(page), f);
    const rad = (box.rotate * Math.PI) / 180;
    const at = (dx: number, dy: number) => ({ x: box.x + dx * Math.cos(rad) - dy * Math.sin(rad), y: box.y + dx * Math.sin(rad) + dy * Math.cos(rad) });
    const rotate = degrees(box.rotate);
    const png = PNG.exec(value)?.[1];
    if (png) {
      const img = await doc.embedPng(Buffer.from(png, "base64"));
      const s = Math.min((box.width - 4) / img.width, (box.height - 2) / img.height);
      page.drawImage(img, { ...at(2, 1), width: img.width * s, height: img.height * s, rotate });
    } else if (f.kind === "checkbox") {
      const [w, h] = [box.width, box.height];
      page.drawLine({ start: at(w * 0.2, h * 0.5), end: at(w * 0.42, h * 0.25), thickness: 1.4, color: INK });
      page.drawLine({ start: at(w * 0.42, h * 0.25), end: at(w * 0.82, h * 0.78), thickness: 1.4, color: INK });
    } else drawText(page, value, box, wide);
    function drawText(on: PDFPage, text: string, b: { width: number; height: number }, measure: (t: string, s: number) => number) {
      const { size, lines } = fit(text, measure, b.width - 4, b.height);
      const step = size * 1.2;
      lines.forEach((line, i) => {
        let x = 2;
        const y = (b.height + lines.length * step) / 2 - (i + 1) * step + size * 0.28;
        for (const r of textRuns(line, faces)) {
          on.drawText(r.text, { ...at(x, y), size, font: r.font as PDFFont, color: INK, rotate });
          x += r.font.widthOfTextAtSize(r.text, size);
        }
      });
    }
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
    for (const word of clean.split(" ")) {
      const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
      if (measure(next, size) <= w) lines[lines.length - 1] = next;
      else {
        if (lines.at(-1)) lines.push("");
        for (const ch of word) {
          if (measure(lines.at(-1)! + ch, size) > w) lines.push("");
          lines[lines.length - 1] += ch;
        }
      }
    }
    if (lines.length * size * 1.2 <= h || size <= 3) return { size, lines };
  }
}
