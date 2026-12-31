"use client";

import type { Editor } from "@tiptap/core";
import { TableHeader } from "@tiptap/extension-table";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { TableMap } from "@tiptap/pm/tables";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { useEffect, useRef, useState } from "react";
import { Plus, X } from "../Icons";
import { Modal } from "../Overlay";
import { Button, ErrorNote, Field, IconButton, Input } from "../ui";
import { Select } from "../Select";
import { cellLook, COL_KINDS, COL_TONES, colOf, compareCells, dateOf, dateText, fitted, lookOf, TICK, type Col, type ColKind, type ColOption } from "@/lib/tables";
import { wordsOf, type Rich } from "@/lib/rich";
import type { Mate } from "@/lib/projects";

// Typed columns while a table is written: how cells look, what's picked instead of typed, and the column's settings.

const json = (n: PMNode) => n.toJSON() as Rich;

function looks(doc: PMNode): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((table, pos) => {
    if (table.type.name !== "table") return !table.isTextblock;
    const map = TableMap.get(table), cols = colsOf(table, map);
    if (cols.some((c) => c && c.kind !== "text")) for (const at of new Set(map.map)) {
      const { left, top } = map.findCell(at), cell = table.nodeAt(at);
      if (!cell || top === 0 || !cols[left]) continue;
      const attrs = cellLook(cols[left], json(cell));
      if (Object.keys(attrs).length) out.push(Decoration.node(pos + 1 + at, pos + 1 + at + cell.nodeSize, attrs));
    }
    return true;
  });
  return DecorationSet.create(doc, out);
}
const colsOf = (table: PMNode, map: TableMap) => Array.from({ length: map.width }, (_, x) => { const h = table.nodeAt(map.map[x]!); return h?.type.name === "tableHeader" ? colOf(h.attrs) : undefined; });

export type Here = { table: PMNode; start: number; map: TableMap; x: number; y: number; pos: number; cell: PMNode; /** Where the header of the column is, when it has one. */ head: number | null; col: Col };
/** The table cell a place in the text is in. */
export function cellHere(doc: PMNode, at: number): Here | null {
  const $p = doc.resolve(at);
  for (let d = $p.depth; d > 1; d--) {
    if (!["tableCell", "tableHeader"].includes($p.node(d).type.name)) continue;
    const table = $p.node(d - 2), start = $p.start(d - 2), map = TableMap.get(table), pos = $p.before(d), { left: x, top: y } = map.findCell(pos - start), col = colsOf(table, map)[x];
    return { table, start, map, x, y, pos, cell: $p.node(d), head: col ? start + map.map[x]! : null, col: col ?? { kind: "text", options: [] } };
  }
  return null;
}

const LOOKS = new PluginKey<DecorationSet>("columns");
function tick(view: EditorView, h: Here) {
  put(view, h, wordsOf(json(h.cell)).trim() === TICK ? "" : TICK);
}
/** Puts one text in a cell, or people. */
function put(view: EditorView, h: Here, what: string | PMNode[]) {
  const { schema } = view.state, kids = typeof what === "string" ? (what ? [schema.text(what)] : []) : what;
  const tr = view.state.tr.replaceWith(h.pos + 1, h.pos + h.cell.nodeSize - 1, schema.nodes.paragraph!.create(null, kids));
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(h.pos + 2 + kids.reduce((n, k) => n + k.nodeSize, 0)))));
}

export const ColumnHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      col: { default: null, parseHTML: (el: HTMLElement) => colOf({ col: el.getAttribute("data-col") }).kind === "text" ? null : el.getAttribute("data-col"), renderHTML: (a: Record<string, unknown>) => (a.col ? { "data-col": a.col as string } : {}) },
      options: { default: null, parseHTML: (el: HTMLElement) => { try { const o = colOf({ col: "choice", options: JSON.parse(el.getAttribute("data-options") ?? "[]") as unknown }).options; return o.length ? o : null; } catch { return null; } }, renderHTML: (a: Record<string, unknown>) => (a.options ? { "data-options": JSON.stringify(a.options) } : {}) },
    };
  },
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin<DecorationSet>({
        key: LOOKS,
        state: { init: (_, s) => looks(s.doc), apply: (tr, was) => (tr.docChanged ? looks(tr.doc) : was) },
        props: {
          decorations: (s: EditorState) => LOOKS.getState(s),
          handleDOMEvents: {
            mousedown: (view, e) => {
              const box = (e.target as HTMLElement).closest?.('td[data-kind="tick"], th[data-kind="tick"]');
              if (!box || !view.editable || e.button !== 0 || e.shiftKey) return false;
              const h = cellHere(view.state.doc, view.posAtDOM(box, 0));
              if (!h) return false;
              e.preventDefault();
              view.focus();
              tick(view, h);
              return true;
            },
          },
          handleTextInput: (view, from, _to, text) => {
            const h = cellHere(view.state.doc, from);
            if (!h || h.y === 0 || h.col.kind !== "tick" || !lookOf(h.col, json(h.cell)).kind) return false;
            if (text === " ") tick(view, h);
            return true;
          },
        },
      }),
    ];
  },
});

/** Picks the value of a cell in a typed column. */
export function CellValue({ editor, h, people, chip }: { editor: Editor; h: Here; people: Mate[]; chip: (label: string, look: React.ReactNode, run: () => void, on: boolean) => React.ReactNode }) {
  const t = wordsOf(json(h.cell)).trim(), now = () => cellHere(editor.state.doc, h.pos + 1);
  const set = (what: string | PMNode[]) => { const at = now(); if (at) { put(editor.view, at, what); editor.view.focus(); } };
  if (h.y === 0) return null;
  if (h.col.kind === "date") return <input type="date" aria-label="Date" value={dateOf(t) ?? ""} onChange={(e) => { const at = now(); if (at && (e.target.value === "" || /^[1-9]/.test(e.target.value))) put(editor.view, at, e.target.value ? dateText(e.target.value) : ""); }} className="h-7 rounded-md border border-line bg-panel px-2 text-[12px]" />;
  if (h.col.kind === "choice") return h.col.options.map((o) => chip(o.name, <span className="rich-chip" data-tone={o.tone}>{o.name}</span>, () => set(t === o.name ? "" : o.name), t === o.name));
  if (h.col.kind === "tick") return chip("Ticked", <>{t === TICK ? "Untick" : "Tick"}</>, () => set(t === TICK ? "" : TICK), t === TICK);
  if (h.col.kind !== "people") return null;
  const there: { id: string; label: string }[] = [];
  h.cell.descendants((n) => { if (n.type.name === "mention") there.push({ id: String(n.attrs.id), label: String(n.attrs.label) }); });
  return people.map((m) => {
    const on = there.some((p) => p.id === m.value);
    return chip(m.label, <>{m.label}</>, () => {
      const { schema } = editor.state, list = on ? there.filter((p) => p.id !== m.value) : [...there, { id: m.value, label: m.label }];
      set(list.flatMap((p, i) => [...(i ? [schema.text(" ")] : []), schema.nodes.mention!.create(p)]));
    }, on);
  });
}

/** Puts the rows in the order of a column, or the other way round when they are in it already. */
export function sortRows(editor: Editor, h: Here) {
  if (Array.from({ length: h.table.childCount }, (_, y) => h.table.child(y)).some((r) => { let tall = false; r.forEach((c) => { tall ||= c.attrs.rowspan > 1; }); return tall; })) return false;
  const top = h.head === null ? 0 : 1, rows = Array.from({ length: h.table.childCount - top }, (_, i) => ({ row: h.table.child(i + top), cell: json(h.table.nodeAt(h.map.map[(i + top) * h.map.width + h.x]!)!) }));
  const order = (down: boolean) => rows.map((r, i) => ({ ...r, i })).sort((a, b) => compareCells(h.col, a.cell, b.cell, down) || a.i - b.i);
  const up = order(false), next = up.every((r, i) => r.i === i) ? order(true) : up;
  let from = h.start;
  for (let i = 0; i < top; i++) from += h.table.child(i).nodeSize;
  const to = h.start + h.table.content.size;
  if (next.some((r, i) => r.i !== i)) editor.view.dispatch(editor.state.tr.replaceWith(from, to, next.map((r) => r.row)).setMeta("columns", "sort"));
  editor.view.focus();
  return true;
}

type Line = ColOption & { was: string | null };
export function ColumnDialog({ editor, head, onClose }: { editor: Editor; head: number; onClose: () => void }) {
  const [from] = useState(() => colOf(editor.state.doc.nodeAt(head)?.attrs));
  const [kind, setKind] = useState<ColKind>(from.kind);
  const [lines, setLines] = useState<Line[]>(() => from.options.map((o) => ({ ...o, was: o.name })));
  const [error, setError] = useState("");
  // The column can move while this is open, when someone else writes above it.
  const at = useRef<number | null>(head);
  useEffect(() => {
    const move = ({ transaction: tr }: { transaction: EditorState["tr"] }) => { if (at.current === null || !tr.docChanged) return; const r = tr.mapping.mapResult(at.current); at.current = r.deleted ? null : r.pos; };
    editor.on("transaction", move);
    return () => { editor.off("transaction", move); };
  }, [editor]);
  const line = (i: number, patch: Partial<Line>) => setLines(lines.map((l, x) => (x === i ? { ...l, ...patch } : l)));
  function save() {
    const options = lines.map((l) => ({ ...l, name: l.name.trim() })).filter((l) => l.name);
    if (kind === "choice" && !options.length) return setError("Add at least one choice");
    if (new Set(options.map((o) => o.name.toLowerCase())).size < options.length) return setError("Two choices have the same name");
    const h = at.current === null ? null : cellHere(editor.state.doc, at.current + 1);
    if (!h || h.y !== 0 || h.head === null) return setError("This column was deleted");
    const col: Col = { kind, options: kind === "choice" ? options.map(({ name, tone }) => ({ name, tone })) : [] };
    const renamed = Object.fromEntries(options.filter((o) => o.was && o.was !== o.name).map((o) => [o.was!, o.name]));
    const { schema, tr } = editor.state;
    // From the last one up, so the places before it stay right.
    for (let y = h.map.height - 1; y > 0; y--) {
      const place = h.map.map[y * h.map.width + h.x]!, cell = h.table.nodeAt(place)!;
      if (h.map.findCell(place).top !== y || cell.childCount !== 1 || cell.firstChild!.type.name !== "paragraph") continue;
      let plain = true;
      cell.firstChild!.forEach((n) => { plain &&= n.isText; });
      const t = cell.textContent, next = plain ? fitted(col, t, renamed) : t;
      if (next !== t) tr.replaceWith(h.start + place + 1, h.start + place + cell.nodeSize - 1, schema.nodes.paragraph!.create(null, next ? schema.text(next) : null));
    }
    tr.setNodeMarkup(h.head, undefined, { ...editor.state.doc.nodeAt(h.head)!.attrs, col: kind === "text" ? null : kind, options: col.options.length ? col.options : null });
    editor.view.dispatch(tr);
    onClose();
  }
  return (
    <Modal title="Column" submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Save column</Button></>}>
      <div className="space-y-4">
        <Field label="Kind"><Select ariaLabel="Kind" value={kind} onChange={(k: ColKind) => { setKind(k); setError(""); if (k === "choice" && !lines.length) setLines([{ name: "", tone: "gray", was: null }]); }} options={COL_KINDS} /></Field>
        {kind === "choice" ? (
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input aria-label={`Choice ${i + 1}`} autoFocus={i === lines.length - 1 && !l.name} maxLength={80} value={l.name} onChange={(e) => line(i, { name: e.target.value })} />
                <div className="w-28 shrink-0"><Select ariaLabel={`Color ${i + 1}`} value={l.tone} onChange={(tone: ColOption["tone"]) => line(i, { tone })} options={COL_TONES.map((t) => ({ value: t, label: `${t[0]!.toUpperCase()}${t.slice(1)}` }))} /></div>
                <IconButton label={`Remove choice ${i + 1}`} onClick={() => setLines(lines.filter((_, x) => x !== i))}><X size={14} /></IconButton>
              </div>
            ))}
            {lines.length < 50 ? <Button variant="ghost" onClick={() => setLines([...lines, { name: "", tone: COL_TONES[lines.length % COL_TONES.length]!, was: null }])}><Plus size={14} /> Add choice</Button> : null}
          </div>
        ) : null}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
