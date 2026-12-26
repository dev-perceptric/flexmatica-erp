"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FloatingHere } from "./Floating";
import { Bold, Braces, Building, CalendarCheck, CalendarDays, ChevronDown, Dollar, FileIcon, Heading, Hourglass, List, ListOrdered, Plus, Repeat, ScrollText, Signature, Users, CalendarSync } from "./Icons";
import { areaClass, ErrorNote, IconButton } from "./ui";
import { emptySection, SECTIONS } from "@/lib/contracts/doc";
import { token, unknownWord, WORDS, type Word } from "@/lib/contracts/words";

const WORD_ICON: Record<Word, React.ReactNode> = { client: <Building />, signatory: <Users />, agency: <Signature />, number: <FileIcon />, monthly: <Repeat />, quarterly: <CalendarDays />, yearly: <CalendarSync />, once: <Dollar />, schedule: <ListOrdered />, start: <CalendarCheck />, term: <Hourglass />, date: <CalendarDays /> };
const MOST = 50000;

/** The words of a contract with the few tools they need: titles, lists, bold, and what comes from the quote. */
export function ContractWriter({ body, words, onChange }: { body: string; /** The fields it can take. All of them when it goes with a quote. */ words?: readonly Word[]; onChange: (body: string) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const odd = unknownWord(body);
  const bare = odd === null && body.trim() ? emptySection(body) : null;
  /** Writes `text` over part of the contract, as if it were typed, so the browser's undo still works. */
  function write(from: number, to: number, text: string, caret = from + text.length, end = caret) {
    const el = area.current!;
    el.focus();
    el.setSelectionRange(from, to);
    if (el.value.length - (to - from) + text.length > MOST) return;
    // At once, so the next key goes into the text and never presses the button again.
    if (!document.execCommand("insertText", false, text)) flushSync(() => onChange(el.value.slice(0, from) + text + el.value.slice(to)));
    el.setSelectionRange(caret, end);
  }
  const at = () => [area.current!.selectionStart, area.current!.selectionEnd] as const;
  /** Puts a mark before every line that's selected, or takes it away again. */
  function lines(mark: string) {
    const [a, b] = at();
    const from = body.lastIndexOf("\n", a - 1) + 1;
    const stop = body.indexOf("\n", b);
    const to = stop < 0 ? body.length : stop;
    const old = body.slice(from, to).split("\n");
    const on = old.every((l) => l.startsWith(mark));
    const next = old.map((l) => (on ? l.slice(mark.length) : mark + l.replace(/^(#{1,4}|-)\s+/, ""))).join("\n");
    write(from, to, next);
  }
  function bold() {
    const [a, b] = at();
    const text = body.slice(a, b);
    write(a, b, `**${text}**`, text ? a + text.length + 4 : a + 2);
  }
  function section(names: readonly string[]) {
    const [, b] = at();
    const stop = body.indexOf("\n", b);
    const to = stop < 0 ? body.length : stop;
    const before = body.slice(0, to).trimEnd();
    const text = `${before ? "\n\n" : ""}${names.map((n) => `## ${n}\n`).join("\n")}`;
    const first = before.length + (before ? 2 : 0) + names[0]!.length + 4;
    write(before.length, to, text, names.length > 1 ? first : undefined);
  }
  return (
    <div className="space-y-3">
      <div role="toolbar" aria-label="Text tools" className="flex flex-wrap items-center gap-1 border-b border-line-light pb-2">
        <Pop label="Section" icon={<ScrollText />}>
          {SECTIONS.map((s) => ({ label: s, icon: <Plus />, run: () => section([s]) }))}
          {[{ label: "All sections", icon: <ScrollText />, run: () => section(SECTIONS) }]}
        </Pop>
        <Pop label={words ? "Field" : "Quote field"} icon={<Braces />}>
          {WORDS.filter((w) => !words || words.includes(w.key)).map((w) => ({ label: w.label, icon: WORD_ICON[w.key], run: () => write(...at(), token(w.key)) }))}
        </Pop>
        <span aria-hidden className="mx-1 h-4 w-px bg-line" />
        <IconButton label="Section title" onClick={() => lines("## ")}><Heading size={16} /></IconButton>
        <IconButton label="Bold" onClick={bold}><Bold size={16} /></IconButton>
        <IconButton label="List" onClick={() => lines("- ")}><List size={16} /></IconButton>
      </div>
      {odd !== null ? <ErrorNote message={`Unknown field: ${odd || "empty"}`} /> : null}
      <textarea ref={area} aria-label="Contract text" placeholder="Contract text" maxLength={MOST} className={`${areaClass} block min-h-[50dvh] resize-none leading-relaxed field-sizing-content`} value={body} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") { e.preventDefault(); bold(); } }} />
      {bare ? <p role="status" className="flex items-center gap-1.5 text-[12px] text-muted"><ScrollText size={14} /> Section without text: {bare}</p> : null}
    </div>
  );
}

type Choice = { label: string; icon: React.ReactNode; run: () => void };
function Pop({ label, icon, children }: { label: string; icon: React.ReactNode; children: Choice[][] | Choice[] }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-8 items-center gap-1.5 rounded-md px-2 text-body hover:bg-hover [&_svg]:size-4 [&_svg]:text-faint">
        {icon} {label} <ChevronDown />
      </button>
      {open ? (
        <FloatingHere placement="bottom-start" onClose={() => setOpen(false)} role="menu" aria-label={label} className="w-56 rounded-lg bg-panel p-1 shadow-pop">
          {children.flat().map((c) => (
            <button key={c.label} type="button" role="menuitem" onClick={() => { flushSync(() => setOpen(false)); c.run(); }} className="flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-hover [&_svg]:size-4 [&_svg]:text-faint">
              {c.icon} {c.label}
            </button>
          ))}
        </FloatingHere>
      ) : null}
    </span>
  );
}
