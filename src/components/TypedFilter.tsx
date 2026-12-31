"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readFilter, suggest, writeFilter, type TypedField } from "@/lib/typedFilter";
import type { FilterGroup } from "@/lib/viewFilters";
import { inputClass } from "./ui";

/** The advanced filter as words. What's typed applies as soon as it reads well; until then the list stays as it was. */
export function TypedFilter({ fields, value, onChange }: { fields: TypedField[]; value: FilterGroup; onChange: (g: FilterGroup) => void }) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => writeFilter(value, fields));
  const [caret, setCaret] = useState(text.length);
  const [on, setOn] = useState(0);
  const [shut, setShut] = useState(false);
  const read = useMemo(() => readFilter(text, fields), [text, fields]);
  const { from, list } = useMemo(() => suggest(text.slice(0, caret), fields), [text, caret, fields]);
  const shown = shut ? [] : list, picked = Math.min(on, shown.length - 1);

  // After a suggestion the cursor goes behind it, before the next key arrives.
  const goes = useRef<number | null>(null);
  useLayoutEffect(() => { if (goes.current !== null) { box.current?.focus(); box.current?.setSelectionRange(goes.current, goes.current); goes.current = null; } });

  function put(next: string, at: number) {
    setText(next); setCaret(at); setOn(0); setShut(false);
    const p = readFilter(next, fields);
    if (p.group) onChange(p.group);
  }
  function take(i: number) {
    const s = shown[i]!, room = text.slice(caret).startsWith(" ") ? "" : " ", next = `${text.slice(0, from)}${s.text}${room}${text.slice(caret)}`, at = from + s.text.length + 1;
    put(next, at);
    goes.current = at;
  }
  // Half a sentence isn't a mistake yet: that's only said once the writing went past it.
  const wrong = read.problem && !read.wants && !list.length ? read.problem : null;
  return (
    <div className="space-y-2">
      <textarea
        ref={box} autoFocus rows={3} value={text} spellCheck={false} autoCapitalize="off" autoComplete="off" maxLength={4000}
        role="combobox" aria-label="Typed filter" aria-expanded={shown.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={shown.length ? `${id}-${picked}` : undefined} aria-invalid={!!wrong} aria-describedby={`${id}-say`}
        placeholder="Status is Doing and Due date in the next 7 days"
        className={`${inputClass} h-auto min-h-20 resize-y py-2 leading-relaxed`}
        onChange={(e) => put(e.target.value, e.target.selectionStart)}
        onSelect={(e) => { const at = e.currentTarget.selectionStart; if (at !== caret) { setCaret(at); setOn(0); } }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") e.preventDefault();
          if (!shown.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOn((picked + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length); }
          else if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) { e.preventDefault(); take(picked); }
          else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setShut(true); }
        }}
      />
      <p id={`${id}-say`} role="status" className={`min-h-4 text-[12px] ${wrong ? "text-danger" : "text-muted"}`}>{wrong ?? (read.problem ? "Pick what comes next, or keep typing" : "")}</p>
      <ul id={`${id}-list`} role="listbox" aria-label="Suggestions" className="flex flex-wrap gap-1">
        {shown.map((s, i) => (
          <li key={s.text} id={`${id}-${i}`} role="option" aria-selected={i === picked} onMouseDown={(e) => e.preventDefault()} onClick={() => take(i)} className={`max-w-full cursor-pointer truncate rounded-md px-2 py-1 text-[12px] ${i === picked ? "bg-pressed text-ink" : "bg-canvas text-body hover:bg-hover"}`}>
            {s.text}{s.hint ? <span className="text-faint"> {s.hint}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
