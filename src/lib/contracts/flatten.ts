import { concatTransformationMatrix, drawObject, PDFArray, PDFBool, PDFDict, type PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, popGraphicsState, pushGraphicsState, StandardFonts, type PDFObject, type PDFPage } from "pdf-lib";

// A PDF's own form fields made part of its pages: what stands in them is on the paper from then on, and nobody can change it
// after a signature. It goes page by page over what's really on the page, because a form's own list of its fields is often
// incomplete, and a field left out of it would take its words with it. Runs in the browser (upload.ts) and on the server
// (stamp.ts, for files saved before this).

/** What a field holds, where nothing in the file says how it looks. */
export type Bare = { page: PDFPage; rect: { x: number; y: number; width: number; height: number }; text: string };
type Box = [number, number, number, number];

const N = (name: string) => PDFName.of(name);

/** Draws every field on its page as it looks now, and takes the form away. Gives back the filled ones that have no look. */
export async function flattenForm(doc: PDFDocument): Promise<{ fields: number; bare: Bare[] }> {
  /** What stands there, looked up when it's only pointed at, or nothing when it's another kind of thing. */
  const look = <T extends PDFObject>(o: PDFObject | undefined, type: { prototype: T }): T | undefined => {
    const at = o instanceof PDFRef ? doc.context.lookup(o) : o;
    return at instanceof (type as never) ? (at as T) : undefined;
  };
  const boxOf = (o: PDFObject | undefined): Box | null => {
    const n = look(o, PDFArray)?.asArray().map((v) => look(v, PDFNumber)?.asNumber());
    return n?.length === 4 && n.every((v) => v !== undefined) ? [Math.min(n[0]!, n[2]!), Math.min(n[1]!, n[3]!), Math.max(n[0]!, n[2]!), Math.max(n[1]!, n[3]!)] : null;
  };
  /** A field's setting, its own or its parent's. */
  const own = (w: PDFDict, key: string): PDFObject | undefined => {
    for (let d: PDFDict | undefined = w, deep = 0; d && deep < 20; d = look(d.get(N("Parent")), PDFDict), deep++) {
      const v = d.get(N(key));
      if (v) return v instanceof PDFRef ? doc.context.lookup(v) : v;
    }
    return undefined;
  };
  const words = (v: PDFObject | undefined): string => {
    if (v instanceof PDFString || v instanceof PDFHexString) return v.decodeText();
    if (v instanceof PDFArray) return v.asArray().map((x) => words(x instanceof PDFRef ? doc.context.lookup(x) : x)).filter(Boolean).join(", ");
    return "";
  };
  const form = look(doc.catalog.get(N("AcroForm")), PDFDict);
  const pages = doc.getPages().map((page) => ({ page, annots: look(page.node.get(N("Annots")), PDFArray)?.asArray() ?? [] }));
  const isField = (ref: PDFObject) => look(look(ref, PDFDict)?.get(N("Subtype")), PDFName)?.decodeText() === "Widget";
  const count = pages.reduce((n, p) => n + p.annots.filter(isField).length, 0);
  if (!count) {
    if (form) doc.catalog.delete(N("AcroForm"));
    return { fields: 0, bare: [] };
  }
  // Words filled in by a program that left the drawing to the reader are drawn now. One the plain font can't write stays bare.
  if (form) {
    try {
      const font = await doc.embedFont(StandardFonts.Helvetica);
      // A reader told to draw every field itself shows the words, not the old picture.
      const fresh = look(form.get(N("NeedAppearances")), PDFBool)?.asBoolean() === true;
      for (const f of doc.getForm().getFields())
        try {
          const held = words(own(f.acroField.dict, "V"));
          const kind = look(own(f.acroField.dict, "FT"), PDFName)?.decodeText();
          if (f.needsAppearancesUpdate() || (fresh && held && (kind === "Tx" || kind === "Ch"))) f.defaultUpdateAppearances(font);
        } catch {
          // Handled below, as a field without a look.
        }
    } catch {
      // A form too broken to read still has its fields on the pages.
    }
  }
  const bare: Bare[] = [];
  for (const { page, annots } of pages) {
    const keep: PDFObject[] = [];
    for (const ref of annots) {
      if (!isField(ref)) {
        keep.push(ref);
        continue;
      }
      const w = look(ref, PDFDict)!;
      const flags = look(w.get(N("F")), PDFNumber)?.asNumber() ?? 0;
      const rect = boxOf(w.get(N("Rect")));
      // Hidden (2) and not shown on screen (32).
      if (flags & 2 || flags & 32 || !rect) continue;
      const kind = look(own(w, "FT"), PDFName)?.decodeText();
      const held = own(w, "V");
      if (kind === "Sig" && !held) continue;
      const normal = look(w.get(N("AP")), PDFDict)?.get(N("N"));
      const on = look(w.get(N("AS")), PDFName);
      const states = look(normal, PDFStream) ? undefined : look(normal, PDFDict);
      const shape = states ? (on ? states.get(on) : undefined) : normal;
      const stream = look(shape, PDFStream);
      const size = rect[2] > rect[0] && rect[3] > rect[1];
      const box = stream && boxOf(stream.dict.get(N("BBox")));
      if (stream && box && size) {
        // The picture's own box, moved and stretched onto the field's (PDF 32000, 12.5.5).
        const m = look(stream.dict.get(N("Matrix")), PDFArray)?.asArray().map((v) => look(v, PDFNumber)?.asNumber() ?? 0) ?? [1, 0, 0, 1, 0, 0];
        const corners = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(([x, y]) => [m[0]! * x! + m[2]! * y! + m[4]!, m[1]! * x! + m[3]! * y! + m[5]!]);
        const [xs, ys] = [corners.map((c) => c[0]!), corners.map((c) => c[1]!)];
        const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        if (x1 > x0 && y1 > y0) {
          const [sx, sy] = [(rect[2] - rect[0]) / (x1 - x0), (rect[3] - rect[1]) / (y1 - y0)];
          stream.dict.set(N("Type"), N("XObject"));
          stream.dict.set(N("Subtype"), N("Form"));
          const key = page.node.newXObject("Field", shape instanceof PDFRef ? shape : doc.context.register(stream as PDFRawStream));
          page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, rect[0] - x0 * sx, rect[1] - y0 * sy), drawObject(key), popGraphicsState());
        }
        continue;
      }
      // Nothing drawn: an empty field has nothing to lose, and a password is never written out.
      const secret = Boolean((look(own(w, "Ff"), PDFNumber)?.asNumber() ?? 0) & 8192) && kind === "Tx";
      const ticked = kind === "Btn" && !states && held instanceof PDFName && held.decodeText() !== "Off";
      const text = secret ? "" : ticked ? "X" : words(held).trim();
      if (text && size) bare.push({ page, rect: { x: rect[0], y: rect[1], width: rect[2] - rect[0], height: rect[3] - rect[1] }, text });
    }
    if (keep.length !== annots.length) page.node.set(N("Annots"), doc.context.obj(keep));
  }
  // Saving draws a form's fields again, so it's emptied too and not only taken off.
  form?.set(N("Fields"), doc.context.obj([]));
  doc.catalog.delete(N("AcroForm"));
  return { fields: count, bare };
}
