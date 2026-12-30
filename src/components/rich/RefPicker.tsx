"use client";

import { useEffect, useState } from "react";
import { CheckSquare, PageText } from "../Icons";
import { Modal } from "../Overlay";
import { Empty, ErrorNote, Input, Loading, must, useApp, useLoad } from "../ui";
import type { RefKind } from "./Links";

type Hit = { kind: string; id: string; title: string; sub: string };
/** Finds a task or a page to link to. Without words it offers what was opened last. */
export function RefPicker({ onPick, onClose }: { onPick: (kind: RefKind, id: string) => void; onClose: () => void }) {
  const { sb, ws } = useApp();
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const [hot, setHot] = useState(0);
  useEffect(() => { const t = setTimeout(() => setAsked(q.trim()), 200); return () => clearTimeout(t); }, [q]);
  const list = useLoad(async () => ({ asked, rows: (must(await (asked ? sb.rpc("search_all", { p_ws: ws.id, p_words: asked }) : sb.rpc("recent_list", { p_ws: ws.id }))) as Hit[]).filter((h) => h.kind === "task" || h.kind === "page").slice(0, 12) }), `refs:${ws.id}:${asked}`);
  const rows = list.data?.rows ?? [], at = Math.min(hot, Math.max(rows.length - 1, 0));
  const pick = (h: Hit) => onPick(h.kind as RefKind, h.id);
  return (
    <Modal title="Link to a task or page" onClose={onClose}>
      <Input
        autoFocus
        aria-label="Find a task or page"
        placeholder="Find a task or page"
        role="combobox"
        aria-expanded
        aria-controls="ref-list"
        value={q}
        onChange={(e) => { setQ(e.target.value); setHot(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setHot(rows.length ? (at + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length : 0); }
          if (e.key === "Enter" && rows[at] && list.data?.asked === q.trim()) { e.preventDefault(); pick(rows[at]!); }
        }}
      />
      {list.error ? <div className="pt-3"><ErrorNote message={list.error} /></div> : !list.data ? <Loading /> : !rows.length ? <Empty compact figure="query" title={asked ? "Nothing found" : "Type a few words"} /> : (
        <ul id="ref-list" role="listbox" aria-label="Tasks and pages" className="mt-2 max-h-72 overflow-y-auto">
          {rows.map((h, i) => (
            <li key={`${h.kind}:${h.id}`} role="option" aria-selected={i === at} onMouseMove={() => i !== hot && setHot(i)} onClick={() => pick(h)} className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] ${i === at ? "bg-hover" : ""}`}>
              <span className="text-faint">{h.kind === "task" ? <CheckSquare size={14} /> : <PageText size={14} />}</span>
              <span className="min-w-0 flex-1"><span className="block wrap-anywhere">{h.title}</span>{h.sub ? <span className="block text-[12px] text-muted wrap-anywhere">{h.sub}</span> : null}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
