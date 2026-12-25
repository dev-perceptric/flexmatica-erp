// Finds where people fill in and sign an uploaded contract, from Omniscient, our own CRM. It only reads where the words
// and lines sit, and never changes or adds contract text. A person checks what it found.
//
// Coordinates are PDF points on the page as it's shown (its /Rotate applied), from the top-left corner, y down: the same
// space pdf.js draws a page in at scale 1. `toUser` and `stampFrame` turn them back into the page's own space for pdf-lib.

export const FIELD_KINDS = ["signature", "initials", "date", "name", "title", "company", "text", "checkbox", "radio", "dropdown", "attachment", "stamp"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];
export const KIND_LABEL: Record<FieldKind, string> = {
  signature: "Signature",
  initials: "Initials",
  date: "Date signed",
  name: "Name",
  title: "Title",
  company: "Company",
  text: "Text",
  checkbox: "Checkbox",
  radio: "Radio group",
  dropdown: "Dropdown",
  attachment: "Attachment",
  // A picture the signer adds, like a company seal (107).
  stamp: "Stamp",
};
export const isKind = (k: unknown): k is FieldKind => typeof k === "string" && (FIELD_KINDS as readonly string[]).includes(k);

export const SOURCES = ["tag", "form", "previous", "layout", "ai", "manual"] as const;
export type Source = (typeof SOURCES)[number];

/** Signer colors, in order. Each is a color scale in globals.css. */
export const SIGNER_COLORS = ["sky", "purple", "orange", "turquoise", "pink", "yellow", "blue", "gray"] as const;
export type SignerColor = (typeof SIGNER_COLORS)[number];
export const colorFor = (position: number): SignerColor => SIGNER_COLORS[(Math.max(1, position) - 1) % SIGNER_COLORS.length]!;
export const colorVar = (c: string, step = 9) => `var(--${(SIGNER_COLORS as readonly string[]).includes(c) ? c : "gray"}-${step})`;

export const MAX_FIELDS = 300;
export const MAX_ROLES = 10;

export type Rect = { x: number; y: number; w: number; h: number };
/** A page's box in its own space (pdf.js `view`, pdf-lib's crop box) and its turn: 0, 90, 180 or 270. */
export type PageBox = { x0: number; y0: number; x1: number; y1: number; rotate: number };
/** Words on a shown page: `y` is the top of the text, `base` its baseline. */
export type TextItem = { str: string; x: number; y: number; w: number; h: number; base: number };
/** A form field the PDF already has: its type, name and box in the page's own space. */
export type Widget = { type: "Sig" | "Tx" | "Btn" | string; name: string; rect: [number, number, number, number]; checkBox?: boolean; required?: boolean };
/** A line drawn on the page, on the shown page: from `x` for `w` points at height `y`. */
export type HRule = { x: number; y: number; w: number };
/** `rules`: the lines drawn on the page that someone could write on; tables' borders and page-wide lines left out. */
export type PageLayout = { page: number; box: PageBox; items: TextItem[]; widgets: Widget[]; rules?: HRule[] };

/**
 * `cover`: a tag's own text, covered when the signed copy is stamped. `sure`: found from what the file says
 * outright (a tag, a form field, a contract sent before) or a signature block with strong evidence, so it's placed; a
 * guess stays a suggestion for a person to accept.
 */
export type Suggestion = { page: number; rect: Rect; kind: FieldKind; role: number; source: Source; required: boolean; cover?: Rect; sure?: boolean };
/** A signer found in the document: its place, a label from its block's heading, and the person the heading names. */
export type RoleGuess = { position: number; label: string; person?: string | null };
export type Detection = { source: Source | null; fields: Suggestion[]; roles: RoleGuess[] };

const r2 = (n: number) => Math.round(n * 100) / 100;
export const turn = (deg: number) => ((((Math.round(deg / 90) * 90) % 360) + 360) % 360) as 0 | 90 | 180 | 270;

// Page math ----------------------------------------------------------------------------------------------------------------

/** The size of a page as it's shown. */
export function viewSize(b: PageBox) {
  const w = Math.abs(b.x1 - b.x0);
  const h = Math.abs(b.y1 - b.y0);
  return turn(b.rotate) % 180 ? { width: h, height: w } : { width: w, height: h };
}

/** A point in the page's own space, on the shown page. The same math as pdf.js's viewport at scale 1. */
export function toView(b: PageBox, x: number, y: number): [number, number] {
  const x0 = Math.min(b.x0, b.x1);
  const y0 = Math.min(b.y0, b.y1);
  const W = Math.abs(b.x1 - b.x0);
  const H = Math.abs(b.y1 - b.y0);
  switch (turn(b.rotate)) {
    case 90:
      return [y - y0, x - x0];
    case 180:
      return [x0 + W - x, y - y0];
    case 270:
      return [y0 + H - y, x0 + W - x];
    default:
      return [x - x0, y0 + H - y];
  }
}

/** A point on the shown page, in the page's own space. */
export function toUser(b: PageBox, vx: number, vy: number): [number, number] {
  const x0 = Math.min(b.x0, b.x1);
  const y0 = Math.min(b.y0, b.y1);
  const W = Math.abs(b.x1 - b.x0);
  const H = Math.abs(b.y1 - b.y0);
  switch (turn(b.rotate)) {
    case 90:
      return [x0 + vy, y0 + vx];
    case 180:
      return [x0 + W - vx, y0 + vy];
    case 270:
      return [x0 + W - vy, y0 + H - vx];
    default:
      return [x0 + vx, y0 + H - vy];
  }
}

/** A box in the page's own space ([x1, y1, x2, y2], any corner order) on the shown page. */
export function rectToView(b: PageBox, [ax, ay, bx, by]: [number, number, number, number]): Rect {
  const [p, q] = [toView(b, ax, ay), toView(b, bx, by)];
  const x = Math.min(p[0], q[0]);
  const y = Math.min(p[1], q[1]);
  return { x: r2(x), y: r2(y), w: r2(Math.abs(p[0] - q[0])), h: r2(Math.abs(p[1] - q[1])) };
}

/**
 * Where pdf-lib draws into a shown box so it reads upright: the box's shown bottom-left corner in the page's own
 * space, and the turn to draw with (text and pictures turn around that corner).
 */
export function stampFrame(b: PageBox, r: Rect) {
  const [x, y] = toUser(b, r.x, r.y + r.h);
  return { x, y, rotate: turn(b.rotate), width: r.w, height: r.h };
}

/** A box kept on its page, at least 4 points each way. */
export function clampRect(r: Rect, size: { width: number; height: number }): Rect {
  const w = Math.max(4, Math.min(r.w, size.width));
  const h = Math.max(4, Math.min(r.h, size.height));
  return { x: r2(Math.min(Math.max(0, r.x), size.width - w)), y: r2(Math.min(Math.max(0, r.y), size.height - h)), w: r2(w), h: r2(h) };
}

const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** How much two boxes cover each other, 0 to 1 (of the smaller one). */
export const coverage = (a: Rect, b: Rect) => overlap(a, b) / Math.max(1e-6, Math.min(a.w * a.h, b.w * b.h));

/**
 * A dragged or resized box pulled onto a detected spot when an edge comes within `tol` points of the spot's: left,
 * right, top and bottom each snap on their own. A move keeps the size; a resize moves only its edges.
 */
export function snapRect(r: Rect, spots: Rect[], mode: "move" | "resize" = "move", tol = 6): Rect {
  let { x, y, w, h } = r;
  let bx = tol + 1;
  let by = tol + 1;
  let dx = 0;
  let dy = 0;
  for (const s of spots) {
    const xs = mode === "move" ? [s.x - x, s.x + s.w - (x + w)] : [s.x + s.w - (x + w)];
    const ys = mode === "move" ? [s.y - y, s.y + s.h - (y + h)] : [s.y + s.h - (y + h)];
    for (const d of xs) if (Math.abs(d) < bx) [bx, dx] = [Math.abs(d), d];
    for (const d of ys) if (Math.abs(d) < by) [by, dy] = [Math.abs(d), d];
  }
  if (bx <= tol) {
    if (mode === "move") x += dx;
    else w += dx;
  }
  if (by <= tol) {
    if (mode === "move") y += dy;
    else h += dy;
  }
  return { x: r2(x), y: r2(y), w: r2(Math.max(4, w)), h: r2(Math.max(4, h)) };
}

// Words with positions -----------------------------------------------------------------------------------------------------

type RawItem = { str: string; transform: number[]; width: number; height: number };

/**
 * pdf.js text items on the shown page. Only words that read left to right on the shown page are kept; words turned
 * another way (a sideways stamp, a margin note) are left out.
 */
export function itemsToView(b: PageBox, raw: RawItem[]): TextItem[] {
  const out: TextItem[] = [];
  for (const it of raw) {
    if (!it.str || !Array.isArray(it.transform)) continue;
    const [a = 1, bb = 0, c = 0, d = 1, e = 0, f = 0] = it.transform;
    const len = Math.hypot(a, bb) || 1;
    const size = it.height || Math.hypot(c, d) || 10;
    const start = toView(b, e, f);
    const end = toView(b, e + (a / len) * it.width, f + (bb / len) * it.width);
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    if (it.width > 0 && (dx <= 0 || Math.abs(dy) > Math.abs(dx) * 0.1)) continue;
    out.push({ str: it.str, x: r2(start[0]), y: r2(start[1] - size), w: r2(Math.max(0, dx)), h: r2(size), base: r2(start[1]) });
  }
  return out;
}

// Drawn lines ------------------------------------------------------------------------------------------------------------

/** One drawing step from pdf.js's operator list, by name: what the page draws, in order. */
export type DrawOp = { fn: string; args: unknown };
type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
/** `t` applied first, then `m`: the PDF's `cm`. */
const mul = (m: M, t: M): M => [m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1], m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3], m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5]];
const at = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const PAINT = new Set(["stroke", "closeStroke", "fill", "eoFill", "fillStroke", "eoFillStroke", "closeFillStroke", "closeEOFillStroke"]);
const STROKES = new Set(["stroke", "closeStroke"]);
const isMatrix = (v: unknown): v is M => Array.isArray(v) && v.length === 6 && v.every((n) => typeof n === "number" && Number.isFinite(n));

/**
 * Lines a page draws, on the shown page: horizontal ones (a signature line, a filled thin bar, a table's border) and
 * vertical ones, from the page's drawing steps with their transforms (save, restore, cm, form objects). White lines
 * draw nothing anyone sees and are left out. Path steps are pdf.js 6's: moveTo 0, lineTo 1, curveTo 2, quadratic 3,
 * close 4.
 */
export function drawnLines(b: PageBox, ops: DrawOp[]): { h: HRule[]; v: Rect[] } {
  const h: HRule[] = [];
  const v: Rect[] = [];
  let ctm: M = ID;
  const stack: M[] = [];
  let fill = "#000000";
  let stroke = "#000000";
  for (const { fn, args } of ops) {
    const a = Array.isArray(args) ? args : [];
    if (fn === "save") stack.push(ctm);
    else if (fn === "restore") ctm = stack.pop() ?? ID;
    else if (fn === "transform" && isMatrix(a)) ctm = mul(ctm, a);
    else if (fn === "paintFormXObjectBegin") {
      stack.push(ctm);
      if (isMatrix(a[0])) ctm = mul(ctm, a[0]);
    } else if (fn === "paintFormXObjectEnd") ctm = stack.pop() ?? ID;
    else if (fn === "setFillRGBColor" && typeof a[0] === "string") fill = a[0].toLowerCase();
    else if (fn === "setStrokeRGBColor" && typeof a[0] === "string") stroke = a[0].toLowerCase();
    else if (fn === "constructPath") {
      const paint = String(a[0] ?? "");
      if (!PAINT.has(paint)) continue;
      if ((STROKES.has(paint) ? stroke : fill) === "#ffffff") continue;
      const data = (Array.isArray(a[1]) ? a[1][0] : null) as ArrayLike<number> | null;
      if (!data || typeof data.length !== "number") continue;
      // Each subpath's points on the shown page, and each straight step on its own.
      let pts: [number, number][] = [];
      let steps: { h?: HRule; v?: Rect }[] = [];
      let cur: [number, number] | null = null;
      const flush = () => {
        let thin = false;
        if (pts.length > 1) {
          const xs = pts.map((p) => p[0]);
          const ys = pts.map((p) => p[1]);
          const x0 = Math.min(...xs);
          const x1 = Math.max(...xs);
          const y0 = Math.min(...ys);
          const y1 = Math.max(...ys);
          if (y1 - y0 <= 3 && x1 - x0 >= 30) h.push({ x: r2(x0), y: r2((y0 + y1) / 2), w: r2(x1 - x0) });
          else if (x1 - x0 <= 3 && y1 - y0 >= 6) v.push({ x: r2(x0), y: r2(y0), w: r2(x1 - x0), h: r2(y1 - y0) });
          thin = (y1 - y0 <= 3 && x1 - x0 >= 30) || (x1 - x0 <= 3 && y1 - y0 >= 6);
        }
        // A thin shape is one line already; a bigger one's long straight steps count on their own.
        if (!thin)
          for (const st of steps) {
            if (st.h) h.push(st.h);
            if (st.v) v.push(st.v);
          }
        pts = [];
        steps = [];
      };
      const view = (x: number, y: number) => {
        const [ux, uy] = at(ctm, x, y);
        return toView(b, ux, uy);
      };
      for (let i = 0; i < data.length; ) {
        const op = data[i]!;
        if (op === 0) {
          flush();
          cur = view(data[i + 1]!, data[i + 2]!);
          pts.push(cur);
          i += 3;
        } else if (op === 1) {
          const p = view(data[i + 1]!, data[i + 2]!);
          // A long straight step inside a bigger shape (a table drawn as one path) counts on its own.
          if (cur && pts.length && (Math.abs(p[0] - cur[0]) > 3 || Math.abs(p[1] - cur[1]) > 3)) {
            const [ax, ay] = cur;
            if (Math.abs(p[1] - ay) <= 1 && Math.abs(p[0] - ax) >= 30) steps.push({ h: { x: r2(Math.min(ax, p[0])), y: r2((ay + p[1]) / 2), w: r2(Math.abs(p[0] - ax)) } });
            else if (Math.abs(p[0] - ax) <= 1 && Math.abs(p[1] - ay) >= 6) steps.push({ v: { x: r2(Math.min(ax, p[0])), y: r2(Math.min(ay, p[1])), w: 0, h: r2(Math.abs(p[1] - ay)) } });
          }
          pts.push(p);
          cur = p;
          i += 3;
        } else if (op === 2) {
          cur = view(data[i + 5]!, data[i + 6]!);
          pts.push(cur);
          i += 7;
        } else if (op === 3) {
          cur = view(data[i + 3]!, data[i + 4]!);
          pts.push(cur);
          i += 5;
        } else if (op === 4) {
          i += 1;
        } else break;
      }
      flush();
    }
  }
  return { h, v };
}

/**
 * The lines someone could write on: horizontal lines 30 points or longer, the same line drawn twice kept once, and
 * left out when they cross most of the page (a header's rule) or meet vertical lines at both ends or cross one (a
 * table's border).
 */
export function writableLines(b: PageBox, lines: { h: HRule[]; v: Rect[] }): HRule[] {
  const width = viewSize(b).width;
  const out: HRule[] = [];
  for (const r of [...lines.h].sort((p, q) => q.w - p.w)) {
    if (r.w > width * 0.85) continue;
    if (out.some((o) => Math.abs(o.y - r.y) <= 1.5 && Math.min(o.x + o.w, r.x + r.w) - Math.max(o.x, r.x) > 0.8 * r.w)) continue;
    const touches = (x: number) => lines.v.some((v) => Math.abs(v.x - x) <= 2.5 && v.y - 2 <= r.y && v.y + v.h + 2 >= r.y);
    const crossed = lines.v.some((v) => v.x > r.x + 3 && v.x < r.x + r.w - 3 && v.y - 2 <= r.y && v.y + v.h + 2 >= r.y);
    if ((touches(r.x) && touches(r.x + r.w)) || crossed) continue;
    out.push(r);
  }
  return out.sort((p, q) => p.y - q.y || p.x - q.x);
}

/** A run of words on one line, with where each character sits. */
export type Segment = { text: string; x0: number; x1: number; top: number; base: number; h: number; xs: number[]; xe: number[] };

/**
 * A page's words in lines (same baseline), and each line in segments: words close together. A wide gap (a tab
 * between two columns of signature blocks) starts a new segment.
 */
export function segments(items: TextItem[]): Segment[][] {
  const words = items.filter((i) => i.str.trim() && i.w > 0).sort((p, q) => p.base - q.base || p.x - q.x);
  const lines: TextItem[][] = [];
  for (const it of words) {
    const line = lines.at(-1);
    const ref = line?.[0];
    if (line && ref && Math.abs(it.base - ref.base) <= Math.max(2, 0.35 * Math.min(it.h, ref.h))) line.push(it);
    else lines.push([it]);
  }
  return lines.map((line) => {
    line.sort((p, q) => p.x - q.x);
    const out: Segment[] = [];
    for (const it of line) {
      const seg = out.at(-1);
      const gap = seg ? it.x - seg.x1 : Infinity;
      const step = it.w / Math.max(1, it.str.length);
      if (!seg || gap > Math.max(14, 1.5 * it.h)) {
        out.push({ text: "", x0: it.x, x1: it.x, top: it.y, base: it.base, h: it.h, xs: [], xe: [] });
      } else if (gap > Math.max(1, it.h * 0.12) && !/\s$/.test(seg.text) && !/^\s/.test(it.str)) {
        seg.text += " ";
        seg.xs.push(seg.x1);
        seg.xe.push(it.x);
      }
      const s = out.at(-1)!;
      for (let i = 0; i < it.str.length; i++) {
        s.text += it.str[i];
        s.xs.push(it.x + step * i);
        s.xe.push(it.x + step * (i + 1));
      }
      s.x1 = Math.max(s.x1, it.x + it.w);
      s.top = Math.min(s.top, it.y);
      s.h = Math.max(s.h, it.h);
    }
    return out;
  });
}

const BLANK = /^[\s:]*([_]{3,}|\.{5,}|…{2,}|-{6,})/;
const isRule = (t: string) => /^\s*([_]{3,}|\.{5,}|…{2,}|-{6,})\s*$/.test(t);

// 1. Text tags ---------------------------------------------------------------------------------------------------------------

const TAG_KIND: Record<string, FieldKind> = { sig: "signature", signature: "signature", init: "initials", initial: "initials", initials: "initials", date: "date", name: "name", title: "title", company: "company", text: "text", check: "checkbox", checkbox: "checkbox" };

/**
 * The tag formats people's contracts already carry, from the signing tools they used before. Each gives the field's kind,
 * its signer number (1 when left out) and whether it's required:
 * - ours: `{{sig:1}}`, `{{date:2}}`, `{{text:1?}}` (`?` is optional)
 * - DocuSign-style anchors: `\s1\` signature, `\i1\` initials, `\d1\` date, `\n1\` name, `\t1\` title, `\c1\` company
 * - Dropbox Sign: `[sig|req|signer1]`, `[date|noreq|signer2]`, `[initial|req|signer1]`, `[text|noreq|signer1]`, `[check|req|signer1]`
 * - Adobe Acrobat Sign: `{{Sig_es_:signer1:signature}}`, `{{Dte_es_:signer2:date}}`, `{{N_es_:signer1:fullname}}`, `{{Ttl_es_:signer1:title}}`
 */
type TagMatch = { kind: FieldKind; role: number; required: boolean };
const ANCHOR: Record<string, FieldKind> = { s: "signature", i: "initials", d: "date", n: "name", t: "title", c: "company" };
const ADOBE: [RegExp, FieldKind][] = [
  [/^(signature|sig)$/, "signature"],
  [/^(initials?|init)$/, "initials"],
  [/^(date|datesigned|date_signed)$/, "date"],
  [/^(fullname|name|signername)$/, "name"],
  [/^(title|jobtitle)$/, "title"],
  [/^(company|companyname)$/, "company"],
  [/^(checkbox|check)$/, "checkbox"],
];
const TAG_FORMATS: { re: RegExp; read: (m: RegExpMatchArray) => TagMatch | null }[] = [
  {
    re: /\{\{\s*(sig|signature|init|initials?|date|name|title|company|text|check|checkbox)\s*(?::\s*(\d{1,2}))?\s*(\?)?\s*\}\}/gi,
    read: (m) => ({ kind: TAG_KIND[m[1]!.toLowerCase()]!, role: Number(m[2]) || 1, required: !m[3] }),
  },
  {
    // Spaces inside are allowed: a copy whose pieces sit a hair apart reads `\ s1 \`.
    re: /\\\s*([sidntc])\s*(\d{1,2})\s*\\/gi,
    read: (m) => ({ kind: ANCHOR[m[1]!.toLowerCase()]!, role: Number(m[2]) || 1, required: true }),
  },
  {
    re: /\[\s*(sig|signature|initials?|date|name|title|company|text|check|checkbox)\s*\|\s*(req|noreq)\s*\|\s*signer\s*(\d{1,2})[^\]]*\]/gi,
    read: (m) => ({ kind: TAG_KIND[m[1]!.toLowerCase()] ?? "text", role: Number(m[3]) || 1, required: m[2]!.toLowerCase() === "req" }),
  },
  {
    re: /\{\{\s*(\*?)[\w-]*_es_\s*:\s*signer\s*(\d{1,2})\s*:\s*([a-z_]+)[^}]*\}\}/gi,
    read: (m) => {
      const t = m[3]!.toLowerCase();
      const kind = ADOBE.find(([re]) => re.test(t))?.[1] ?? "text";
      return { kind, role: Number(m[2]) || 1, required: kind === "signature" || m[1] === "*" };
    },
  },
];

/** The least size of a field, so a short tag still makes a box a person can sign in. */
const MIN: Record<FieldKind, { w: number; h: number }> = {
  signature: { w: 120, h: 24 },
  initials: { w: 40, h: 20 },
  date: { w: 80, h: 14 },
  name: { w: 100, h: 14 },
  title: { w: 100, h: 14 },
  company: { w: 100, h: 14 },
  text: { w: 80, h: 14 },
  checkbox: { w: 12, h: 12 },
  radio: { w: 100, h: 30 },
  dropdown: { w: 100, h: 14 },
  attachment: { w: 120, h: 20 },
  stamp: { w: 48, h: 48 },
};

/** Backslashes as fonts and browsers sometimes write them (full-width, set minus, yen), and marks nobody sees. */
const SLASHES = /[\\\uff3c\u2216\u29f5\u29f9\ufe68\u00a5]/g;
const UNSEEN = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;
/** Text as tags are read in it: odd backslashes made plain, unseen marks made spaces. Same length, so every character keeps its place. */
export const tagText = (s: string) => s.replace(UNSEEN, " ").replace(SLASHES, "\\");

/** Tags in plain text (a Word file's own words, by page): each one's kind, signer and page. */
export function textTags(pages: string[]): (TagMatch & { page: number })[] {
  const out: (TagMatch & { page: number })[] = [];
  pages.forEach((text, i) => {
    const t = tagText(text);
    for (const { re, read } of TAG_FORMATS)
      for (const m of t.matchAll(re)) {
        const hit = read(m);
        if (hit) out.push({ ...hit, role: Math.min(MAX_ROLES, Math.max(1, hit.role)), page: i + 1 });
      }
  });
  return out;
}

type TagHit = Suggestion & { cover: Rect; col: number; lineBase: number; lineH: number; at: number };

/**
 * Every tag on the pages, read line by line: a line's pieces are joined (a space between), so a tag split across
 * pieces of text is still one tag. The field covers the tag and grows right to the least size, never over the next
 * words on its line (a label, the next column), and up to the least height, never over the line above.
 */
function findTags(pages: PageLayout[]): TagHit[] {
  const out: TagHit[] = [];
  for (const p of pages) {
    const size = viewSize(p.box);
    const lines = segments(p.items);
    const all = lines.flat();
    for (const line of lines) {
      let text = "";
      const xs: number[] = [];
      const xe: number[] = [];
      const of: number[] = [];
      line.forEach((s, k) => {
        if (k) {
          text += " ";
          xs.push(line[k - 1]!.x1);
          xe.push(s.x0);
          of.push(k);
        }
        text += s.text;
        xs.push(...s.xs);
        xe.push(...s.xe);
        for (let c = 0; c < s.text.length; c++) of.push(k);
      });
      const read = tagText(text);
      for (const { re, read: parse } of TAG_FORMATS)
        for (const m of read.matchAll(re)) {
          const t = parse(m);
          if (!t) continue;
          const i = m.index!;
          const j = i + m[0].length - 1;
          const s = line[of[i]!]!;
          const end = line[of[j]!]!;
          const x = xs[i]!;
          const x2 = xe[j]!;
          const min = MIN[t.kind];
          const bottom = Math.max(s.base, end.base) + Math.max(2, s.h * 0.25);
          const top = Math.min(s.top, end.top);
          const after = read.slice(j + 1).search(/\S/);
          const room = Math.min(after >= 0 ? xs[j + 1 + after]! - 4 : Infinity, size.width) - x;
          const w = Math.max(x2 - x, Math.min(min.w, room));
          const ceil = Math.max(0, ...all.filter((o) => o.base < top - 1 && o.x1 > x && o.x0 < x + w).map((o) => o.base + Math.max(1, o.h * 0.22)));
          const y = Math.min(top, Math.max(bottom - min.h, ceil));
          // What's covered when stamping: the tag's own characters, never the words around it.
          const cover = { x: r2(x - 0.5), y: r2(top), w: r2(x2 - x + 1), h: r2(Math.max(s.base, end.base) + Math.max(1.5, s.h * 0.22) - top) };
          out.push({ page: p.page, rect: clampRect({ x, y, w, h: bottom - y }, size), kind: t.kind, role: Math.min(MAX_ROLES, Math.max(1, t.role)), source: "tag", required: t.required, cover: clampRect(cover, size), col: s.x0, lineBase: s.base, lineH: s.h, at: x });
        }
    }
  }
  return out;
}

/** A field over each tag (any format in TAG_FORMATS), for that tag's signer. */
export function tagFields(pages: PageLayout[]): Suggestion[] {
  return findTags(pages)
    .slice(0, MAX_FIELDS)
    .map((t) => ({ page: t.page, rect: t.rect, kind: t.kind, role: t.role, source: t.source, required: t.required, cover: t.cover, sure: true }));
}

/**
 * Tags and their signers: each signer named by the heading over its first tag's column ("Perceptric LLC",
 * "Client: Václav Slavík" is Client, for Václav Slavík), else "Signer 2". A heading two signers share (a copy that
 * set both columns on one line) is split where the second one's prefix starts.
 */
export function tagDetection(pages: PageLayout[]): Detection {
  const hits = findTags(pages).slice(0, MAX_FIELDS);
  const fields: Suggestion[] = hits.map((t) => ({ page: t.page, rect: t.rect, kind: t.kind, role: t.role, source: t.source, required: t.required, cover: t.cover, sure: true }));
  if (!hits.length) return { source: null, fields: [], roles: [] };
  const firsts = [...new Set(hits.map((h) => h.role))].sort((a, b) => a - b).map((role) => hits.filter((h) => h.role === role).sort((a, b) => a.page - b.page || a.lineBase - b.lineBase || a.at - b.at)[0]!);
  const heads = new Map<number, Segment | null>();
  const segs = new Map<number, Segment[]>();
  for (const f of firsts) {
    if (!segs.has(f.page)) segs.set(f.page, segments(pages.find((p) => p.page === f.page)!.items).flat());
    heads.set(f.role, headingAbove(segs.get(f.page)!, f.col, f.lineBase, f.lineH));
  }
  const roles: RoleGuess[] = firsts.map((f) => {
    const head = heads.get(f.role);
    if (!head) return { position: f.role, label: `Signer ${f.role}` };
    const sharing = firsts.filter((g) => g.page === f.page && heads.get(g.role) === head).sort((a, b) => a.at - b.at);
    const parts = sharing.length > 1 ? splitHeading(head.text, sharing.length) : [head.text];
    const text = parts.length === sharing.length ? parts[sharing.indexOf(f)]! : sharing.length > 1 ? "" : head.text;
    const p = text ? headingParts(text) : null;
    return { position: f.role, label: p?.label || `Signer ${f.role}`, ...(p?.person ? { person: p.person } : {}) };
  });
  return { source: "tag", fields, roles };
}

/** One line holding several headings ("Perceptric LLC Client: Václav Slavík") cut where each prefix starts. */
function splitHeading(text: string, n: number): string[] {
  const starts = [0, ...[...text.matchAll(new RegExp(`\\s(?=${PREFIX_WORDS}\\s*:)`, "gi"))].map((m) => m.index! + 1)];
  if (starts.length !== n) return [];
  return starts.map((s, i) => text.slice(s, starts[i + 1] ?? text.length).trim());
}

// 2. The PDF's own form fields -----------------------------------------------------------------------------------------

const kindByName = (name: string, fallback: FieldKind): FieldKind =>
  /initial/i.test(name) ? "initials" : /sig/i.test(name) && fallback === "signature" ? "signature" : /date/i.test(name) ? "date" : /title|position/i.test(name) ? "title" : /company|organi[sz]ation|employer/i.test(name) ? "company" : /name/i.test(name) ? "name" : fallback;

/**
 * Signature widgets become Signature fields, text boxes Text (or Name, Title, Date, Company by their name), and
 * check boxes Checkbox. A number in the field's name is its signer; without one, each signature starts a signer and
 * the other fields go to the nearest signature on their page.
 */
export function formFields(pages: PageLayout[]): Suggestion[] {
  type W = Suggestion & { named: number | null; key: string };
  const all: W[] = [];
  for (const p of pages) {
    const size = viewSize(p.box);
    for (const w of p.widgets) {
      const base: FieldKind | null = w.type === "Sig" ? "signature" : w.type === "Tx" ? "text" : w.type === "Btn" && w.checkBox ? "checkbox" : null;
      if (!base) continue;
      const rect = rectToView(p.box, w.rect);
      if (rect.w < 4 || rect.h < 4) continue;
      const kind = base === "checkbox" ? "checkbox" : kindByName(w.name, base);
      const digits = /(\d{1,2})\D*$/.exec(w.name)?.[1];
      const n = digits ? Number(digits) : null;
      all.push({ page: p.page, rect: clampRect(rect, size), kind, role: 1, source: "form", required: kind === "signature" || kind === "initials" || kind === "date" || Boolean(w.required), named: n && n >= 1 && n <= MAX_ROLES ? n : null, key: w.name });
    }
  }
  if (all.some((f) => f.named === null)) {
    const sigs = all.filter((f) => f.kind === "signature").sort((a, b) => a.page - b.page || a.rect.y - b.rect.y || a.rect.x - b.rect.x);
    sigs.forEach((s, i) => (s.role = s.named ?? Math.min(MAX_ROLES, i + 1)));
    for (const f of all) {
      if (f.kind === "signature") continue;
      if (f.named !== null) f.role = f.named;
      else {
        const near = sigs.filter((s) => s.page === f.page).sort((a, b) => dist(a.rect, f.rect) - dist(b.rect, f.rect))[0];
        f.role = near?.role ?? 1;
      }
    }
  } else for (const f of all) f.role = f.named!;
  return all.slice(0, MAX_FIELDS).map((f) => ({ page: f.page, rect: f.rect, kind: f.kind, role: f.role, source: f.source, required: f.required, sure: true }));
}
const dist = (a: Rect, b: Rect) => Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2));

// 4. Signature blocks in the layout --------------------------------------------------------------------------------------------

const LABELS: { kind: FieldKind; re: RegExp; sign?: boolean; colon?: boolean }[] = [
  { kind: "signature", re: /(?:authori[sz]ed\s+)?signature|sign\s+here|signed/iy, sign: true },
  { kind: "signature", re: /by/iy, sign: true, colon: true },
  { kind: "initials", re: /initials?/iy },
  { kind: "date", re: /date\s+signed|dated|date/iy },
  { kind: "name", re: /(?:printed|print|full|typed)\s+name|name/iy },
  { kind: "title", re: /title|position|its/iy, colon: true },
  { kind: "company", re: /company(?:\s+name)?|organi[sz]ation/iy, colon: true },
];

/** `party`: who the label names, as in "Signature of the Client" or "Name of SEO Agency". */
type Hit = { kind: FieldKind; label: [number, number]; blank: [number, number] | null; sign: boolean; party?: string };

/** "of the Client", "for SEO Agency", "of Authorized Signatory" after a label: a party (or a signer word) and how long it is. */
function partyAfter(after: string): { len: number; party: string | null } | null {
  const m = /^\s+(?:of|for)\s+(?:the\s+)?([^:_…\n]{2,48}?)(?=\s*:|\s*[_.…]{3,}|\s{2,}|\s*$)/i.exec(after);
  if (!m) return null;
  const who = m[1]!.trim().replace(/[,;]+$/, "");
  if (/^(?:authori[sz]ed\s+)?(?:signatory|signer|representative|officer|witness)$/i.test(who)) return { len: m[0].length, party: null };
  return PARTY_WORD.test(who) || BUSINESS.test(who) || looksLikePerson(who) ? { len: m[0].length, party: who } : null;
}

/** Labels in a segment ("By:", "Name: ____", "Signature ______ Date ______") and the blank after each, if any. */
export function labelsIn(text: string): Hit[] {
  const out: Hit[] = [];
  let i = 0;
  while (i < text.length) {
    // A label starts the segment, or follows a blank or two spaces.
    const before = text.slice(0, i);
    if (i > 0 && !/(\s{2,}|[_.…-]{3,}\s*|\t)$/.test(before)) {
      const next = text.slice(i).search(/\s{2,}|[_…]{3,}|\.{5,}|\t/);
      if (next < 0) break;
      i += Math.max(1, next);
      while (i < text.length && /[\s_.…-]/.test(text[i]!)) i++;
      continue;
    }
    let hit: Hit | null = null;
    for (const l of LABELS) {
      l.re.lastIndex = i;
      const m = l.re.exec(text);
      if (!m) continue;
      let end = i + m[0].length;
      let after = text.slice(end);
      if (/^[a-z0-9]/i.test(after)) continue; // part of a longer word
      // "Signature of the Client", "Name of SEO Agency": the label names its party.
      const of = l.kind === "signature" || l.kind === "name" || l.kind === "title" || l.kind === "date" || l.kind === "initials" ? partyAfter(after) : null;
      if (of) {
        end += of.len;
        after = text.slice(end);
      }
      const colon = /^\s*:/.test(after);
      if (colon) end += after.indexOf(":") + 1;
      const rest = text.slice(end);
      const b = BLANK.exec(rest);
      const empty = /^\s*$/.test(rest) || /^\s{2,}/.test(rest);
      if (!b && !empty) continue; // "Name: Ana Ruiz" is filled in already; "By and between" is prose
      if (l.colon && !colon && !b) continue; // a bare "By" or "Its" needs a colon or a line
      const start = b ? end + rest.indexOf(b[1]!) : -1;
      hit = { kind: l.kind, label: [i, end], blank: b ? [start, start + b[1]!.length] : null, sign: Boolean(l.sign), ...(of?.party ? { party: of.party } : {}) };
      break;
    }
    if (!hit) {
      const next = text.slice(i).search(/\s{2,}|[_…]{3,}|\.{5,}|\t/);
      if (next < 0) break;
      i += Math.max(1, next);
      while (i < text.length && /[\s_.…-]/.test(text[i]!)) i++;
      continue;
    }
    out.push(hit);
    i = hit.blank ? hit.blank[1] : hit.label[1];
    while (i < text.length && /[\s_.…-]/.test(text[i]!)) i++;
  }
  return out;
}

const HEIGHT = (kind: FieldKind, lineH: number) => (kind === "signature" || kind === "initials" ? Math.min(36, Math.max(20, lineH * 2.6)) : kind === "checkbox" ? Math.max(10, lineH) : Math.min(22, Math.max(13, lineH * 1.5)));
const WIDTH: Record<FieldKind, number> = { signature: 200, initials: 60, date: 130, name: 180, title: 180, company: 180, text: 160, checkbox: 12, radio: 160, dropdown: 160, attachment: 160, stamp: 96 };

type Found = Suggestion & { col: number; lineBase: number; lineH: number; sign: boolean };

const PREFIX_WORDS = "(?:the\\s+)?(?:client|customer|company|provider|service\\s+provider|vendor|supplier|contractor|consultant|agency|buyer|seller|licensee|licensor|purchaser|party\\s+[a-z12])";
const PREFIX = new RegExp(`^${PREFIX_WORDS}\\s*:\\s*`, "i");
/** A heading over a signature block as a signer's name: "Client: POEdit" is POEdit; "CLIENT" stays Client. */
export function roleLabel(heading: string): string {
  const t = heading.replace(/\s+/g, " ").replace(/[:,;]+$/, "").trim();
  const named = t.replace(PREFIX, "").trim();
  const out = named && named !== t ? named : t;
  // Capitals read normally; a company's suffix stays as it's written (LLC, LLP, PLC).
  const read = /^[A-Z0-9\s.,&'-]+$/.test(out) && /[A-Z]{3}/.test(out) ? out.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\b(Llc|Llp|Lp|Plc|Pllc|Usa|Uk|Us|Ag|Nv|Bv)\b/g, (w) => w.toUpperCase()) : out;
  return read.slice(0, 80);
}

const BUSINESS = /\b(llc|l\.l\.c|inc|incorporated|ltd|limited|co|corp|corporation|company|plc|llp|lp|gmbh|ag|sa|sas|sarl|bv|nv|oy|ab|aps|pty|pte|srl|spa|group|holdings|partners|technologies|technology|tech|solutions|services|labs|studio|studios|agency|consulting|systems|software|media|ventures|capital|bank|university|foundation|association|institute|hospital|clinic)\b/i;
const PARTICLE = /^(van|von|de|der|den|da|di|du|del|della|la|le|dos|das|bin|al|el|ten|ter)$/i;
/** "Václav Slavík" or "Ana de la Cruz": two to four capitalized words, no digits and no business words. */
export function looksLikePerson(s: string): boolean {
  const t = s.replace(/\s+/g, " ").trim();
  if (!t || /[\d,&@/()+]/.test(t) || BUSINESS.test(t)) return false;
  const words = t.split(" ");
  const named = words.filter((w) => !PARTICLE.test(w));
  return words.length <= 5 && named.length >= 2 && named.length <= 4 && named.every((w) => /^\p{Lu}[\p{Ll}'’-]*\p{Ll}\.?$/u.test(w) || /^\p{Lu}\.$/u.test(w));
}

/**
 * A heading as a signer's label and the person it names. "Client: Václav Slavík" is Client, for Václav Slavík;
 * "Client: POEdit" is POEdit; a heading that is only a person's name is both.
 */
export function headingParts(heading: string): { label: string; person: string | null } {
  const t = heading.replace(/\s+/g, " ").replace(/[:,;]+$/, "").trim();
  const m = PREFIX.exec(t);
  const rest = m ? t.slice(m[0].length).trim() : "";
  if (m && rest && looksLikePerson(rest)) return { label: roleLabel(m[0].replace(/\s*:\s*$/, "")), person: rest.slice(0, 200) };
  const label = roleLabel(heading);
  return { label, person: !m && looksLikePerson(label) ? label : null };
}

const ANY_TAG = TAG_FORMATS.map(({ re }) => new RegExp(re.source, re.flags.replace("g", "")));
/** A line that fills in a label ("Name: Ana Ruiz", "Date: \d1\") is never a block's heading. */
const FILLED = /^\s*(by|name|printed\s+name|print\s+name|full\s+name|title|date|dated|signature|signed|initials?|its|e-?mail|address|phone|tel)\s*:/i;

/**
 * A block's heading: the closest words above its first line (`lineBase`) that share its column (`col`), within 120
 * points, and aren't a label, a blank line or a tag. Null when the closest is a sentence or too long to be a name.
 */
export function headingAbove(all: Segment[], col: number, lineBase: number, lineH: number): Segment | null {
  const cands = all.filter((s) => s.base < lineBase - lineH * 0.5 && lineBase - s.base < 120 && s.x0 < col + 140 && s.x1 > col - 10 && !labelsIn(s.text).length && !isRule(s.text) && /[a-z]/i.test(s.text) && !FILLED.test(s.text) && !ANY_TAG.some((re) => re.test(tagText(s.text))));
  const pick = cands.sort((a, b) => b.base - a.base)[0];
  if (!pick || pick.text.trim().length > 80 || /[.!?]\s*$/.test(pick.text.replace(/\b(LLC|Inc|Ltd|Co|Corp|L\.?P|PLC|GmbH|S\.?A)\.?$/i, ""))) return null;
  return pick;
}

/** Words that open the part of a contract where the parties sign. */
const SIGN_ZONE = /in\s+witness\s+where(?:of|by)|agreed\s+(?:to\s+)?and\s+accepted|accepted\s+and\s+agreed|signature\s+page|executed\s+(?:this|as\s+of|by)|signed\s+(?:for\s+and\s+)?on\s+behalf|duly\s+authori[sz]ed|by\s+signing\s+below|(?:have|has)\s+(?:signed|executed)\s+this/i;
/** A caption under a line that names who signs there: a person, a company or a party's word. */
const PARTY_WORD = new RegExp(`^${PREFIX_WORDS}\\b`, "i");
const asCaption = (t: string) => t.replace(/\s+/g, " ").replace(/^for\s*:?\s*/i, "").replace(/[,;:]+$/, "").trim();
const namesSomeone = (t: string) => {
  const c = asCaption(t);
  // "Name of SEO Agency" is a label for a name, never the name of who signs.
  if (/^(?:authori[sz]ed\s+)?(?:signature|signed|name|printed\s+name|print\s+name|full\s+name|title|date|initials?)\b/i.test(c)) return false;
  return Boolean(c) && c.length <= 80 && !/[.!?]$/.test(c.replace(/\b(LLC|Inc|Ltd|Co|Corp|PLC|GmbH|S\.?A)\.?$/i, "")) && (looksLikePerson(c) || BUSINESS.test(c) || PARTY_WORD.test(c));
};
/** A page's top and bottom bands, where headers and footers sit. */
const BAND = 0.08;
const bandKey = (t: string) => t.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();

/** Scores: a slot is kept at KEEP and placed outright at SURE; between, it's a suggestion a person accepts. */
export const KEEP = 40;
export const SURE = 70;

/**
 * Every place someone could write, scored from what's around it. A slot is a blank of underscores or dots, a
 * drawn line, or the room after a "Label:". Its label is read to its left ("Name: ____"), under it (a caption under a
 * line) or, for a line over a printed name or company, from that name. Points for a signing label, a line to write
 * on, the part of the contract where the parties sign (after "IN WITNESS WHEREOF" and the like, else the last two
 * pages), a stack of By, Name, Title and Date, the same stack in another column (two parties) and a heading; points
 * off for a lone word with no colon and no line, a row of a table, a page's header or footer (initials aside) and a
 * line already written on. Slots are grouped into blocks by column and closeness; a block with no signature is left
 * out unless it sits beside one, and a bare line on top of a block without a signature is that block's signature.
 */
type Slot = Found & { score: number; line: boolean; unknown?: boolean; person?: string | null; caption?: string | null; party?: string | null };

export function layoutFields(pages: PageLayout[]): Detection {
  const slots: Slot[] = [];
  const heads = new Map<Found, string>();
  const last = Math.max(0, ...pages.map((p) => p.page));
  // The part where the parties sign: from the first words that open it, on their page and after.
  let zone: { page: number; y: number } | null = null;
  // Headers and footers: the same words in a page's top or bottom band on half the pages or more.
  const bandCount = new Map<string, number>();
  for (const p of pages) {
    const H = viewSize(p.box).height;
    const keys = new Set<string>();
    for (const s of segments(p.items).flat()) {
      if (!zone && SIGN_ZONE.test(s.text)) zone = { page: p.page, y: s.top };
      if (s.top < H * BAND || s.base > H * (1 - BAND)) keys.add(bandKey(s.text));
    }
    for (const k of keys) bandCount.set(k, (bandCount.get(k) ?? 0) + 1);
  }
  const repeated = (t: string) => pages.length >= 3 && (bandCount.get(bandKey(t)) ?? 0) >= Math.ceil(pages.length / 2);
  const inZone = (page: number, y: number) => (zone ? page > zone.page || (page === zone.page && y >= zone.y) : false);

  for (const p of pages) {
    const size = viewSize(p.box);
    const lines = segments(p.items);
    const all = lines.flat();
    // Each word on its own, with where it sits; runs of underscores, dots and dashes are blanks, not words.
    const words = all.flatMap((sg) => [...sg.text.matchAll(/[^\s_…]+/g)].filter((m) => !/^[.\-–—:]+$/.test(m[0])).map((m) => ({ x: sg.xs[m.index!]!, w: sg.xe[m.index! + m[0].length - 1]! - sg.xs[m.index!]!, y: sg.top, base: sg.base })));
    /** The lowest line above `top` that shares x with [a, b]: a field never grows over it. */
    const ceiling = (top: number, a: number, b: number) => Math.max(0, ...all.filter((s) => s.base < top - 1 && s.x1 > a && s.x0 < b).map((s) => s.base + Math.max(1, s.h * 0.22)));
    // Lines to write on: drawn ones, and runs of underscores or dots that are the whole of their words.
    const rules: (HRule & { h: number; used?: boolean })[] = [...(p.rules ?? []).map((r) => ({ ...r, h: 10 })), ...all.filter((s) => isRule(s.text)).map((s) => ({ x: s.x0, y: s.base + 1, w: s.x1 - s.x0, h: s.h }))];
    /** Words sitting on a line: someone already wrote there (a typed name), so it's no blank. */
    const writtenOn = (r: HRule) => words.some((w) => w.base >= r.y - 16 && w.base <= r.y + 1.5 && Math.min(w.x + w.w, r.x + r.w) - Math.max(w.x, r.x) > 0.5 * Math.max(1, w.w));
    const add = (o: { kind: FieldKind; rect: Rect; sign: boolean; col: number; s: Segment | { top: number; base: number; h: number }; line: boolean; base: number; unknown?: boolean; person?: string | null; caption?: string | null; label?: string; party?: string | null }) => {
      const ceil = ceiling(o.s.top, o.rect.x, o.rect.x + o.rect.w);
      const top = Math.max(o.rect.y, ceil);
      const h = o.rect.y + o.rect.h - top;
      if (h < 9 || o.rect.w < (o.kind === "checkbox" ? 8 : 40)) return;
      const rect = clampRect({ ...o.rect, y: top, h }, size);
      // Never over words, anywhere on the page.
      if (words.some((w) => w.x < rect.x + rect.w - 1 && w.x + w.w > rect.x + 1 && w.y < rect.y + rect.h - 1 && w.base > rect.y + 2)) return;
      let score = o.unknown ? 0 : o.kind === "signature" ? (o.caption && !o.label ? 30 : 35) : 20;
      if (o.line) score += 15;
      else if (o.label && /:\s*$/.test(o.label)) score += 5;
      else if (o.label) score -= 15;
      score += inZone(p.page, rect.y) ? 20 : !zone && p.page >= last - 1 ? 10 : 0;
      const inBand = rect.y < size.height * BAND || rect.y + rect.h > size.height * (1 - BAND);
      if (inBand && o.label && repeated(o.label)) score += o.kind === "initials" ? 10 : -40;
      slots.push({ page: p.page, rect, kind: o.kind, role: 1, source: "layout", required: o.kind !== "text" && o.kind !== "checkbox" && o.kind !== "company", col: o.col, lineBase: o.base, lineH: o.s.h, sign: o.sign, score, line: o.line, unknown: o.unknown, person: o.person ?? null, caption: o.caption ?? null, party: o.party ?? null });
    };
    // Words much bigger than the page's text are headings ("Signature" over a section), never labels.
    const sizes = all.map((x) => x.h).sort((a, b) => a - b);
    const body = sizes[Math.floor(sizes.length / 2)] ?? 10;
    for (const line of lines) {
      for (const s of line) {
        if (isRule(s.text) || s.h > body * 1.3) continue;
        const hits = labelsIn(s.text);
        // A caption under a line ("Authorized Signature" under "______") is that line's label: read with the line.
        const caption = hits.length === 1 && hits[0]!.label[0] === 0 && !hits[0]!.blank && rules.some((r) => r.x < s.x1 && r.x + r.w > s.x0 && s.base - r.y > 1 && s.base - r.y < Math.max(28, 2.6 * s.h) && !(r.y >= s.top - 2 && r.y <= s.base + 6 && r.x > s.x0));
        if (caption) continue;
        // A table's header row ("Date  Description  Amount"): many pieces on one line and none of them a blank.
        const tableRow = line.length >= 3 && !line.some((o) => o !== s && labelsIn(o.text).length) && !hits.some((h) => h.blank);
        for (const hit of hits) {
          const kind = hit.kind;
          const h = HEIGHT(kind, s.h);
          const labelText = s.text.slice(hit.label[0], hit.label[1]);
          if (hit.blank) {
            const x = s.xs[hit.blank[0]]!;
            const x2 = s.xe[hit.blank[1] - 1]!;
            const bottom = s.base + 3;
            add({ kind, rect: { x, y: bottom - h, w: x2 - x, h }, sign: hit.sign, col: s.x0, s, line: true, base: s.base, label: labelText, party: hit.party });
            continue;
          }
          // The label ends its piece: a line on its row to its right, else the room to its right.
          const lx = s.xe[hit.label[1] - 1]! + 4;
          const onRow = rules.filter((r) => !r.used && Math.abs(r.y - (s.base + 1)) <= Math.max(4, s.h * 0.5) && r.x >= lx - 8 && r.x - lx <= 220).sort((a, b) => a.x - b.x)[0];
          if (onRow) {
            onRow.used = true;
            if (writtenOn(onRow)) continue;
            const hh = kind === "signature" || kind === "initials" ? Math.min(36, Math.max(h, onRow.y + 1 - ceiling(s.top, onRow.x, onRow.x + onRow.w) - 2)) : h;
            add({ kind, rect: { x: onRow.x, y: onRow.y + 1 - hh, w: onRow.w, h: hh }, sign: hit.sign, col: s.x0, s, line: true, base: s.base, label: labelText, party: hit.party });
            continue;
          }
          // A lone word with no colon and no line ("Signature" as a title) is no place to write.
          if (tableRow || !/:\s*$/.test(labelText)) continue;
          const bottom = s.base + 3;
          const top = bottom - h;
          // Room to the right ends at the next words on any line this box would reach (another column's text).
          const blockers = all.filter((o) => o !== s && o.x0 > lx && o.top < bottom && o.base + 2 > top).map((o) => o.x0 - 8);
          const right = Math.min(...blockers, lx + WIDTH[kind], size.width - 24);
          add({ kind, rect: { x: lx, y: top, w: right - lx, h }, sign: hit.sign, col: s.x0, s, line: false, base: s.base, label: labelText, party: hit.party });
        }
      }
    }
    // Lines no label to their left took: a caption under them names what goes there, or who signs there.
    for (const r of rules) {
      if (r.used || writtenOn(r)) continue;
      const below = all.filter((c) => !isRule(c.text) && c.x0 < r.x + r.w && c.x1 > r.x && c.x0 >= r.x - 12 && c.base - r.y > 1 && c.base - r.y < Math.max(28, 2.6 * c.h)).sort((a, b) => a.base - b.base)[0];
      const cap = below ? labelsIn(below.text)[0] : undefined;
      const lineH = below?.h ?? 10;
      const s = { top: r.y - 12, base: r.y, h: lineH };
      const hh = (kind: FieldKind) => (kind === "signature" || kind === "initials" ? Math.min(36, Math.max(HEIGHT(kind, lineH), r.y + 1 - ceiling(r.y - 1, r.x, r.x + r.w) - 2)) : HEIGHT(kind, lineH));
      if (cap && cap.label[0] === 0) {
        const k = cap.kind;
        add({ kind: k, rect: { x: r.x, y: r.y + 1 - hh(k), w: r.w, h: hh(k) }, sign: cap.sign, col: r.x, s, line: true, base: r.y, label: below!.text.slice(cap.label[0], cap.label[1]), party: cap.party });
      } else if (below && namesSomeone(below.text)) {
        // "______" over "Václav Slavík" or "Perceptric LLC": where that party signs.
        const c = asCaption(below.text);
        add({ kind: "signature", rect: { x: r.x, y: r.y + 1 - hh("signature"), w: r.w, h: hh("signature") }, sign: true, col: r.x, s, line: true, base: r.y, caption: c, person: looksLikePerson(c) ? c : null });
      } else add({ kind: "signature", rect: { x: r.x, y: r.y + 1 - hh("signature"), w: r.w, h: hh("signature") }, sign: true, col: r.x, s, line: true, base: r.y, unknown: true });
    }
    // Headings: the closest words above a block's first line that share its column and aren't a label or a line.
    // A label that names its party ("Signature of the Client") says whose block it is; else the heading above.
    for (const f of slots.filter((x) => x.page === p.page)) {
      if (f.party) {
        heads.set(f, f.party);
        continue;
      }
      const pick = headingAbove(all, f.col, f.lineBase, f.lineH);
      if (pick) heads.set(f, pick.text.trim());
    }
  }

  // Blocks: slots on a page in one column, close together from top to bottom.
  const blocks: Slot[][] = [];
  const byPage = new Map<number, Slot[]>();
  for (const f of slots) byPage.set(f.page, [...(byPage.get(f.page) ?? []), f]);
  for (const list of byPage.values()) {
    const cols: Slot[][] = [];
    for (const f of [...list].sort((a, b) => a.col - b.col)) {
      const c = cols.find((g) => Math.abs(g[0]!.col - f.col) <= 40);
      if (c) c.push(f);
      else cols.push([f]);
    }
    for (const c of cols) {
      c.sort((a, b) => a.lineBase - b.lineBase || a.rect.x - b.rect.x);
      let cur: Slot[] = [];
      for (const f of c) {
        const prev = cur.at(-1);
        if (prev && f.lineBase - prev.lineBase > Math.max(54, prev.lineH * 4.5)) {
          blocks.push(cur);
          cur = [];
        }
        cur.push(f);
      }
      if (cur.length) blocks.push(cur);
    }
  }
  // A bare line on top of a block with no signature is where it's signed; other bare lines say nothing.
  for (const b of blocks) {
    const known = b.filter((f) => !f.unknown);
    const top = b.find((f) => f.unknown);
    if (top && known.length && !known.some((f) => f.kind === "signature") && b.indexOf(top) === 0) {
      top.unknown = false;
      top.score += 25;
    }
    for (let i = b.length - 1; i >= 0; i--) if (b[i]!.unknown) b.splice(i, 1);
  }
  const live = blocks.filter((b) => b.length);
  // A block with no signature joins the signature block of the same party (a "Name of the Client" a page before its
  // "Signature of the Client"), else the one beside it on the same lines ("Signature ____" and "Date ____" side by
  // side); alone, it's left out.
  const kept = live.filter((b) => b.some((f) => f.kind === "signature"));
  const partyOf = (b: Slot[]) => {
    const p = b.find((f) => f.party)?.party;
    return p ? roleLabel(p).toLowerCase() : null;
  };
  for (const b of live) {
    if (kept.includes(b)) continue;
    const who = partyOf(b);
    const host = (who ? kept.find((k) => partyOf(k) === who) : undefined) ?? kept.find((k) => k[0]!.page === b[0]!.page && k.some((f) => b.some((g) => Math.abs(f.lineBase - g.lineBase) <= 3)));
    if (host) host.push(...b);
  }
  // A stack (a signature and more), the same stack again elsewhere (another party) and a heading all add.
  const shape = (b: Slot[]) => b.map((f) => f.kind).sort().join(",");
  for (const b of kept) {
    const head = b.some((f) => heads.has(f));
    const twin = kept.some((o) => o !== b && shape(o) === shape(b));
    for (const f of b) f.score += (b.length >= 2 ? 15 : 0) + (twin ? 10 : 0) + (head ? 5 : 0);
  }
  // Signers: one per heading (or the person or company a line's caption names); a block without either is a signer by
  // its place on the page.
  kept.sort((a, b) => a[0]!.page - b[0]!.page || a[0]!.col - b[0]!.col || a[0]!.lineBase - b[0]!.lineBase);
  const roles: RoleGuess[] = [];
  const keyOf = new Map<string, number>();
  const stackIndex = new Map<string, number>();
  const fields: (Suggestion & { score: number })[] = [];
  for (const b of kept) {
    const good = b.filter((f) => f.score >= KEEP);
    if (!good.some((f) => f.kind === "signature")) continue;
    const head = b.find((f) => f.party)?.party ?? b.map((f) => heads.get(f)).find(Boolean) ?? b.find((f) => f.caption)?.caption ?? null;
    const pageCols = [...new Set(kept.filter((k) => k[0]!.page === b[0]!.page).map((k) => Math.round(k[0]!.col / 40)))].sort((x, y) => x - y);
    const colIndex = pageCols.indexOf(Math.round(b[0]!.col / 40));
    const sk = `${b[0]!.page}:${colIndex}`;
    const stack = stackIndex.get(sk) ?? 0;
    stackIndex.set(sk, stack + 1);
    const key = head ? `h:${roleLabel(head).toLowerCase()}` : `c:${colIndex}:${stack}`;
    let role = keyOf.get(key);
    if (!role) {
      role = Math.min(MAX_ROLES, roles.length + 1);
      const parts = head ? headingParts(head) : null;
      const person = parts?.person ?? b.find((f) => f.person)?.person ?? null;
      if (roles.length < MAX_ROLES) roles.push({ position: role, label: parts?.label || `Signer ${role}`, ...(person ? { person } : {}) });
      keyOf.set(key, role);
    }
    for (const f of good) fields.push({ page: f.page, rect: f.rect, kind: f.kind, role, source: "layout", required: f.required, sure: f.score >= SURE, score: f.score });
  }
  // Where two boxes cover each other, the better one stays.
  const out = dedupe([...fields].sort((a, b) => b.score - a.score))
    .sort((a, b) => fields.indexOf(a) - fields.indexOf(b))
    .slice(0, MAX_FIELDS)
    .map((f) => ({ page: f.page, rect: f.rect, kind: f.kind, role: f.role, source: f.source, required: f.required, sure: f.sure }));
  const used = new Set(out.map((f) => f.role));
  return { source: out.length ? "layout" : null, fields: out, roles: out.length ? roles.filter((r) => used.has(r.position)) : [] };
}

/** Boxes that cover each other by more than half are one field: the first one found stays. */
export function dedupe<T extends { page: number; rect: Rect }>(list: T[]): T[] {
  const out: T[] = [];
  for (const f of list) if (!out.some((o) => o.page === f.page && coverage(o.rect, f.rect) > 0.5)) out.push(f);
  return out;
}

/** Signers named by number ("Signer 1", "Signer 2"), for tags and form fields. */
const numbered = (fields: Suggestion[]): RoleGuess[] => [...new Set(fields.map((f) => f.role))].sort((a, b) => a - b).map((n) => ({ position: n, label: `Signer ${n}` }));

/**
 * Tags win over the layout. Each signature-block field near a tag signer's tags (same page, its column) joins that
 * signer only when it has no tag of that kind and the field covers no tag; the rest of a block, beside no tags, is a
 * signer of its own after the tagged ones when it has a signature line.
 */
export function withTags(tags: Detection, layout: Detection): Detection {
  if (!tags.fields.length) return layout;
  const fields = [...tags.fields];
  const roles = tags.roles.map((r) => ({ ...r }));
  const tagged = [...new Set(tags.fields.map((f) => f.role))];
  let next = Math.max(0, ...tagged, ...roles.map((r) => r.position)) + 1;
  const area = (role: number, page: number) => {
    const own = tags.fields.filter((f) => f.role === role && f.page === page);
    if (!own.length) return null;
    const x = Math.min(...own.map((f) => f.rect.x));
    const y = Math.min(...own.map((f) => f.rect.y));
    return { x, y, w: Math.max(...own.map((f) => f.rect.x + f.rect.w)) - x, h: Math.max(...own.map((f) => f.rect.y + f.rect.h)) - y };
  };
  /** The tag signer whose tags sit around this field, or null. */
  const nearest = (f: Suggestion) => {
    let best: { role: number; d: number } | null = null;
    const cx = f.rect.x + f.rect.w / 2;
    const cy = f.rect.y + f.rect.h / 2;
    for (const role of tagged) {
      const a = area(role, f.page);
      if (!a || cx < a.x - 60 || cx > a.x + a.w + 60 || cy < a.y - 150 || cy > a.y + a.h + 150) continue;
      const d = dist(a, f.rect);
      if (!best || d < best.d) best = { role, d };
    }
    return best?.role ?? null;
  };
  for (const lr of layout.roles) {
    const mine = layout.fields.filter((f) => f.role === lr.position && !tags.fields.some((t) => t.page === f.page && overlap(t.rect, f.rect) > 0));
    const rest: Suggestion[] = [];
    const joined = new Set<number>();
    for (const f of mine) {
      const role = nearest(f);
      if (role === null) rest.push(f);
      else {
        joined.add(role);
        if (!tags.fields.some((t) => t.role === role && t.kind === f.kind)) fields.push({ ...f, role });
      }
    }
    // A tag signer with no heading takes the block's, when the whole block is its.
    const only = joined.size === 1 && !rest.length ? roles.find((r) => r.position === [...joined][0]) : undefined;
    if (only && /^Signer \d+$/.test(only.label) && !/^Signer \d+$/.test(lr.label)) Object.assign(only, { label: lr.label }, lr.person ? { person: lr.person } : {});
    if (rest.some((f) => f.kind === "signature") && next <= MAX_ROLES) {
      const position = next++;
      roles.push({ ...lr, position, label: /^Signer \d+$/.test(lr.label) ? `Signer ${position}` : lr.label });
      for (const f of rest) fields.push({ ...f, role: position });
    }
  }
  return { source: "tag", fields: dedupe(fields).slice(0, MAX_FIELDS), roles: roles.sort((a, b) => a.position - b.position) };
}

/** Tags first (with any signature blocks they leave open), then the PDF's own form fields, then the layout. */
export function detectFields(pages: PageLayout[]): Detection {
  const tags = tagDetection(pages);
  if (tags.fields.length) return withTags(tags, layoutFields(pages));
  const form = formFields(pages);
  if (form.length) return { source: "form", fields: form, roles: numbered(form) };
  return layoutFields(pages);
}
