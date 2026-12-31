"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { publishedCommands } from "@/lib/commands";
import { GO, keyName, NEW, NOTE_KEYS, PLACES, readKey, type Go } from "@/lib/keys";
import { viewPath } from "@/lib/viewPaths";
import { OnTop } from "./Floating";
import { ArrowRight, Building, CheckSquare, FileIcon, Folder, Handshake, Keyboard, MessageCircle, PageText, Plus, Receipt, Rocket, SearchIcon, Sliders, Sparkles, StickyNote, Target, User, Users } from "./Icons";
import { listError, requestNew, requestView } from "./ListTools";
import { Loader } from "./Loader";
import { Modal } from "./Overlay";
import { openAsk, useAskReady } from "./AskAI";
import { openTask } from "./openTask";
import { Kbd, must, Switch, useApp, useLoad } from "./ui";

// Getting to anything: the search window (⌘K), and the single keys.

const OPEN = "app:search";
const KEYS = "app:keys";
const NOTES = "app:notes";
const OFF = "flexmatica:keys-off";
export const openSearch = () => window.dispatchEvent(new Event(OPEN));
export const openNotes = () => window.dispatchEvent(new Event(NOTES));
export const onOpenNotes = (f: () => void) => { window.addEventListener(NOTES, f); return () => window.removeEventListener(NOTES, f); };
const keysOff = () => { try { return window.localStorage.getItem(OFF) === "1"; } catch { return false; } };
export const MOD = typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform) ? "⌘" : "Ctrl";

type Hit = { kind: string; id: string; title: string; sub: string | null; near: string | null; at_: string | null; done: boolean };
type Row = { id: string; label: string; sub?: string | null; near?: string | null; icon: React.ReactNode; keys?: string; done?: boolean; danger?: boolean; run: () => void };
type Part = { name: string; rows: Row[] };
const KIND: Record<string, { name: string; icon: React.ReactNode }> = {
  task: { name: "Tasks", icon: <CheckSquare size={15} /> }, project: { name: "Projects", icon: <Folder size={15} /> }, client: { name: "Clients", icon: <Building size={15} /> }, person: { name: "People", icon: <User size={15} /> }, deal: { name: "Deals", icon: <Handshake size={15} /> },
  goal: { name: "Goals", icon: <Target size={15} /> }, release: { name: "Releases", icon: <Rocket size={15} /> }, team: { name: "Teams", icon: <Users size={15} /> },
  page: { name: "Pages", icon: <PageText size={15} /> },
  quote: { name: "Quotes", icon: <FileIcon size={15} /> }, invoice: { name: "Invoices", icon: <Receipt size={15} /> }, comment: { name: "Comments", icon: <MessageCircle size={15} /> }, view: { name: "Views", icon: <Sliders size={15} /> },
};
// What an agency turned off isn't found either.
const SWITCHED: Record<string, string> = { goal: "goals", release: "releases", team: "teams" };
const pathOf = (h: Pick<Hit, "kind" | "id" | "near" | "at_">) =>
  h.kind === "task" ? `/tasks/${h.id}` : h.kind === "project" ? `/projects/${h.id}` : h.kind === "page" ? `/wiki/${h.id}` : h.kind === "goal" || h.kind === "release" || h.kind === "team" ? `/projects/${h.kind}s/${h.id}` : h.kind === "client" ? `/clients/${h.id}` : h.kind === "person" ? `/people?open=${h.id}` : h.kind === "deal" ? `/deals?open=${h.id}` : h.kind === "quote" ? `/quotes/${h.id}` : h.kind === "invoice" ? `/invoices/${h.id}` : h.kind === "comment" ? `/tasks/${h.at_}` : viewPath(h.near ?? "", h.at_, h.id);

/** Goes to a page, or opens the window for something new on its list. */
function useGo() {
  const router = useRouter();
  const path = usePathname();
  return (g: Go) => {
    // A task made from a project's own page belongs in that project.
    if (g.make) requestNew(g.make);
    if (!(g.make && (path === g.path || (g.make === "tasks" && /^\/projects\/(?!cycles$|templates$|goals$|releases$|teams$)[^/]+$/.test(path))))) router.push(g.path);
  };
}

/** Listens for the keys, and shows the windows they open. One for the whole app. */
export function Reach() {
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [off, setOff] = useState(keysOff);
  const go = useGo();
  const latest = useRef({ off, go });
  useEffect(() => { latest.current = { off, go }; });
  useEffect(() => {
    let before = "";
    let timer = 0;
    const search = () => { setHelp(false); setOpen(true); };
    const keys = () => { setOpen(false); setHelp(true); };
    const press = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        // In a text, it makes a link there.
        if (e.defaultPrevented) return;
        e.preventDefault();
        return search();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "/") { e.preventDefault(); return keys(); }
      const key = keyName(e);
      if (!key || e.defaultPrevented || e.repeat || e.isComposing || latest.current.off) return;
      const at = e.target as HTMLElement | null;
      if (at?.closest?.("input, textarea, select, [contenteditable=true], [role=menu], [role=listbox], [role=combobox]")) return;
      // With a window open its own keys count, except for an open task, which has these.
      if ([...document.querySelectorAll("[aria-modal=true], [role=menu], [data-floating]:not([role=tooltip])")].some((el) => el.getClientRects().length && !el.querySelector("[data-task]") && !el.closest("[data-task]"))) return;
      const deeds = openTask()?.deeds ?? [];
      const got = readKey(before, key, [...GO, ...NEW].map((g) => g.keys).concat(NOTE_KEYS, "?", deeds.map((d) => d.key)));
      clearTimeout(timer);
      before = got.wait ?? "";
      if (before) timer = window.setTimeout(() => { before = ""; }, 1500);
      if (!got.run) return;
      e.preventDefault();
      if (got.run === "?") return keys();
      if (got.run === NOTE_KEYS) return openNotes();
      const deed = deeds.find((d) => d.key === got.run);
      if (deed) return deed.run();
      latest.current.go([...GO, ...NEW].find((g) => g.keys === got.run)!);
    };
    window.addEventListener("keydown", press);
    window.addEventListener(OPEN, search);
    window.addEventListener(KEYS, keys);
    return () => { clearTimeout(timer); window.removeEventListener("keydown", press); window.removeEventListener(OPEN, search); window.removeEventListener(KEYS, keys); };
  }, []);
  const turn = (on: boolean) => { setOff(!on); try { if (on) window.localStorage.removeItem(OFF); else window.localStorage.setItem(OFF, "1"); } catch {} };
  return (
    <>
      {open ? <Search onClose={() => setOpen(false)} /> : null}
      {help ? <Shortcuts on={!off} onTurn={turn} onClose={() => setHelp(false)} /> : null}
    </>
  );
}

function Search({ onClose }: { onClose: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const go = useGo();
  const ask = useAskReady();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Read once, before this window takes the focus.
  const [from] = useState(() => ({ focus: document.activeElement as HTMLElement | null, task: openTask(), picked: publishedCommands() }));
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const [hot, setHot] = useState(0);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { const t = setTimeout(() => setAsked(q.trim()), 150); return () => clearTimeout(t); }, [q]);
  const recent = useLoad(async () => must(await sb.rpc("recent_list", { p_ws: ws.id })) as { kind: string; id: string; title: string; sub: string | null }[], `recent:${ws.id}`);
  const found = useLoad(async () => ({ asked, hits: asked ? (must(await sb.rpc("search_all", { p_ws: ws.id, p_words: asked })) as Hit[]) : [] }), `search:${ws.id}:${asked}`);
  const back = () => { onClose(); if (from.focus?.isConnected) from.focus.focus({ preventScroll: true }); };
  const run = (r: Row) => { back(); r.run(); };
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (label: string) => words.every((w) => label.toLowerCase().includes(w));
  const hitRow = (h: Hit): Row => ({ id: `${h.kind}:${h.id}`, label: h.title, sub: h.sub, near: h.kind === "view" ? null : h.near, done: h.done && h.kind === "task", icon: KIND[h.kind]?.icon, run: () => { router.push(pathOf(h)); if (h.kind === "view") requestView(h.near ?? "", h.id); } });
  const goRow = (g: Go, icon: React.ReactNode): Row => ({ id: g.keys || g.path, label: g.label, icon, keys: g.keys, run: () => go(g) });

  const parts = useMemo((): Part[] => {
    const picked = from.picked?.ids.length ? from.picked : null;
    const does: Part[] = [
      { name: from.task ? from.task.title : "", rows: (from.task?.deeds ?? []).map((d) => ({ id: `deed:${d.key}`, label: d.label, icon: <CheckSquare size={15} />, keys: d.key, run: d.run })) },
      { name: picked ? `${picked.ids.length} ${picked.noun}` : "", rows: from.task ? [] : (picked?.commands ?? []).map((c) => ({ id: `do:${c.id}`, label: c.label, icon: c.icon as React.ReactNode, danger: c.danger, run: () => void Promise.resolve(c.run(picked!.ids)).catch((e) => listError(e instanceof Error ? e.message : String(e))) })) },
    ];
    const make: Part = { name: "New", rows: [...NEW.map((g) => goRow(g, <Plus size={15} />)), { id: "note", label: "Notes", icon: <StickyNote size={15} />, keys: NOTE_KEYS, run: openNotes }] };
    const places: Part = { name: "Go to", rows: [...[...GO, ...(words.length ? PLACES : [])].map((g) => goRow(g, <ArrowRight size={15} />)), { id: "keys", label: "Keyboard shortcuts", icon: <Keyboard size={15} />, keys: "?", run: () => window.dispatchEvent(new Event(KEYS)) }] };
    const all = words.length
      ? [
          ...Object.entries(KIND).map(([kind, k]) => ({ name: k.name, rows: (found.data?.hits ?? []).filter((h) => h.kind === kind && (!(kind in SWITCHED) || ws.above?.includes(SWITCHED[kind]!))).map(hitRow) })),
          ...[...does, make, places].map((p) => ({ ...p, rows: p.rows.filter((r) => fits(r.label)) })),
          { name: "AI", rows: ask ? [{ id: "ask", label: `Ask AI: ${q.trim()}`, icon: <Sparkles size={15} />, run: () => openAsk(q.trim()) }] : [] },
        ]
      : [...does, { name: "Opened last", rows: (recent.data ?? []).slice(0, 6).map((r) => hitRow({ ...r, near: null, at_: null, done: false })) }, make, places];
    return all.filter((p) => p.rows.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, found.data, recent.data, from, ws.above, ask]);
  const rows = parts.flatMap((p) => p.rows);
  const busy = words.length > 0 && (q.trim() !== asked || found.data?.asked !== asked) && !found.error;
  const at = Math.min(hot, Math.max(rows.length - 1, 0));
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [at, parts]);
  let n = -1;
  return (
    <OnTop>
      <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/20 p-3 pt-[max(12px,12vh)]" onMouseDown={(e) => { if (e.target === e.currentTarget) back(); }}>
        <div role="dialog" aria-modal="true" aria-label="Search" className="rise flex max-h-[min(34rem,76vh)] w-full max-w-xl flex-col overflow-hidden rounded-xl bg-panel shadow-pop">
          <label className="flex min-h-12 items-center gap-2.5 border-b border-line px-4">
            {busy ? <Loader size={3} className="shrink-0 text-faint" /> : <SearchIcon size={16} className="shrink-0 text-faint" />}
            <input
              ref={input} type="text" value={q} role="combobox" aria-expanded aria-controls="search-rows" aria-activedescendant={rows[at] ? `s-${at}` : undefined} aria-label="Search" maxLength={200} autoComplete="off" spellCheck={false}
              placeholder="Search, or type what you want to do"
              onChange={(e) => { setQ(e.target.value); setHot(0); }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (rows.length) setHot((at + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length); }
                // Enter waits for what was typed, so it never opens an answer to something else.
                else if (e.key === "Enter") { e.preventDefault(); if (!busy && rows[at]) run(rows[at]); }
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (q) { setQ(""); setHot(0); } else back(); }
                else if (e.key === "Tab") e.preventDefault();
              }}
              className="h-12 min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint"
            />
          </label>
          <div ref={list} id="search-rows" role="listbox" aria-label="Results" className="min-h-0 overflow-y-auto p-1.5">
            {parts.map((p) => (
              <div key={p.name} role="group" aria-label={p.name}>
                <p className="px-2.5 pt-2 pb-1 text-[12px] text-faint wrap-anywhere">{p.name}</p>
                {p.rows.map((r) => {
                  n += 1;
                  const i = n;
                  return (
                    <div key={r.id} id={`s-${i}`} role="option" aria-selected={i === at} onMouseMove={() => { if (i !== at) setHot(i); }} onMouseDown={(e) => e.preventDefault()} onClick={() => run(r)} className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] ${i === at ? "bg-hover" : ""} ${r.danger ? "text-danger" : ""}`}>
                      <span className={`shrink-0 ${r.danger ? "" : "text-faint"}`}>{r.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className={`wrap-anywhere ${r.done ? "text-muted line-through" : ""}`}>{r.label}</span>
                        {r.sub ? <span className="ml-2 text-[12px] text-faint wrap-anywhere">{r.sub}</span> : null}
                        {r.near ? <span className="block text-[12px] text-muted wrap-anywhere">{r.near}</span> : null}
                      </span>
                      {r.keys ? <span className="hidden shrink-0 gap-1 sm:flex">{r.keys.split(" ").map((k, i) => <Kbd key={i}>{k.toUpperCase()}</Kbd>)}</span> : null}
                    </div>
                  );
                })}
              </div>
            ))}
            {found.error && words.length ? <p className="px-2.5 py-3 text-[13px] text-danger">Couldn&apos;t search. Check your connection and try again.</p> : !rows.length && !busy ? <p className="px-2.5 py-6 text-center text-[13px] text-muted">Nothing found</p> : null}
          </div>
        </div>
      </div>
    </OnTop>
  );
}

const TASK_KEYS: [string, string][] = [["s", "Change status"], ["p", "Change priority"], ["a", "Pick people"], ["i", "Assign to me, or take me off"], ["d", "Set due date"], ["b", "Set start date"], ["l", "Add labels"], ["m", "Move to a project"], ["t", "Start or stop the timer"], ["c", "Write a comment"], ["f", "Follow or stop following"], ["y", "Copy link"]];
function Shortcuts({ on, onTurn, onClose }: { on: boolean; onTurn: (on: boolean) => void; onClose: () => void }) {
  const part = (name: string, rows: [string, string][]) => (
    <section>
      <h3 className="pb-1 text-[12px] text-muted">{name}</h3>
      <ul>{rows.map(([keys, text]) => <li key={keys + text} className="flex min-h-8 items-center justify-between gap-3 border-b border-line-light text-[13px]"><span className="min-w-0 wrap-anywhere">{text}</span><span className="flex shrink-0 gap-1">{keys.split(" ").map((k, i) => <Kbd key={i}>{k.length === 1 ? k.toUpperCase() : k}</Kbd>)}</span></li>)}</ul>
    </section>
  );
  return (
    <Modal wide title="Keyboard shortcuts" onClose={onClose}>
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-6">
          {part("Anywhere", [[`${MOD} K`, "Search and do things"], ["?", "This list"], [NOTE_KEYS, "Notes"], ...NEW.map((g): [string, string] => [g.keys, g.label])])}
          {part("On an open task", TASK_KEYS)}
        </div>
        <div className="space-y-6">
          {part("Go to", GO.map((g) => [g.keys, g.label]))}
          {part("On a board or a list", [["↑ ↓ ← →", "Move between tasks"], ["Space", "Pick up, then drop"], ["Enter", "Open"]])}
          {part("On the timeline", [["← →", "Move a day"], ["Shift ← →", "Change the last day"]])}
        </div>
      </div>
      <div className="mt-6 flex items-center justify-between gap-3 border-t border-line pt-4 text-[13px]">
        <span className="min-w-0">Single keys, like G then T. Turn them off if you ever press one by accident. {MOD} K keeps working.</span>
        <Switch label="Single keys" on={on} onChange={onTurn} />
      </div>
    </Modal>
  );
}
