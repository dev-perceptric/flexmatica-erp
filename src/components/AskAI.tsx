"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { blocks, pieces, type AskNews, type Line, type Say, type Shown, type Waits } from "@/lib/ask";
import { nameFromEmail } from "@/lib/names";
import { ArrowUp, Check, History, MessageCircle, Plus, Sparkles, StopSquare, X } from "./Icons";
import { Loader } from "./Loader";
import { openTask } from "./openTask";
import { Sheet } from "./Overlay";
import { Menu } from "./RecordBits";
import { announceChange, Badge, Button, IconButton, must, useApp, useLoad } from "./ui";

// Asking the AI about the work, and letting it change tasks after a yes (docs/logic.md, section 46).

const OPEN = "app:ask";
export const openAsk = (text = "") => window.dispatchEvent(new CustomEvent(OPEN, { detail: text }));
/** Whether there's an AI here. Without one, nothing mentions it. */
export function useAskReady() {
  return !!useLoad(async () => { const r = await fetch("/api/ask"); return r.ok && ((await r.json()) as { ready: boolean }).ready; }, "ask:ready", "ask:ready").data;
}

type Chat = { id: string; title: string; shown: Shown[]; waits: Waits | null; busy_until: string | null };
const EXAMPLES = ["What is overdue, and who has it?", "What did we finish this week?", "Which clients have unpaid invoices?", "Create a task for me: call the new client tomorrow"];
const VERB = { create: ["Create", "Created"], change: ["Change", "Changed"], comment: ["Comment on", "Commented on"] } as const;

export function AskAI() {
  const ready = useAskReady();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  useEffect(() => {
    const on = (e: Event) => { const t = (e as CustomEvent<string>).detail; if (t) setText(t); setOpen(true); };
    window.addEventListener(OPEN, on);
    return () => window.removeEventListener(OPEN, on);
  }, []);
  return <Sheet open={open && ready} over peek onClose={() => setOpen(false)} label="Ask AI">{ready ? <Talk text={text} setText={setText} onClose={() => setOpen(false)} /> : null}</Sheet>;
}

function Talk({ text, setText, onClose }: { text: string; setText: (t: string) => void; onClose: () => void }) {
  const { sb, ws, session } = useApp();
  const path = usePathname();
  const [id, setId] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown[]>([]);
  const [waits, setWaits] = useState(false);
  const [now, setNow] = useState<{ text: string; looks: string[] } | null>(null);
  const [error, setError] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const cut = useRef<AbortController | null>(null);
  const past = useLoad(async () => must(await sb.from("ai_chats").select("id, title, updated_at").eq("workspace_id", ws.id).order("updated_at", { ascending: false }).limit(20)) as { id: string; title: string }[], `ask:past:${ws.id}`);
  const pastReload = past.reload;
  useEffect(() => { box.current?.focus(); return () => cut.current?.abort(); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [shown, now?.text, now?.looks.length, error]);

  const show = useCallback(async (chat: string) => {
    const { data } = await sb.from("ai_chats").select("id, title, shown, waits, busy_until").eq("id", chat).maybeSingle();
    const c = data as Chat | null;
    if (!c) return false;
    setId(c.id); setShown(c.shown); setWaits(!!c.waits);
    return !!c.busy_until && new Date(c.busy_until).getTime() > Date.now();
  }, [sb]);
  /** Follows an answer that goes on without this window, until it's there. */
  const follow = useCallback(async (chat: string) => {
    const mine = (cut.current = new AbortController());
    while (!mine.signal.aborted) {
      const busy = await show(chat).catch(() => true);
      if (mine.signal.aborted) return;
      if (!busy) { setNow(null); announceChange(); return; }
      setNow((n) => n ?? { text: "", looks: [] });
      await new Promise((r) => setTimeout(r, 1500));
    }
  }, [show]);
  const start = (chat: string | null) => { cut.current?.abort(); setNow(null); setError(""); setId(chat); setShown([]); setWaits(false); if (chat) void follow(chat); box.current?.focus(); };

  const send = async (body: { text: string } | { yes: boolean; call?: string }) => {
    if (now) return;
    const mine = (cut.current = new AbortController());
    const before = shown, was = waits;
    setError(""); setNow({ text: "", looks: [] }); setWaits(false);
    if ("text" in body) { setShown([...shown, { who: "you", text: body.text }]); setText(""); }
    let chat = id, over = false;
    const back = (why: string) => { setShown(before); setWaits(was); setError(why); setNow(null); if ("text" in body) setText(body.text); };
    try {
      const here = openTask();
      const res = await fetch("/api/ask", { method: "POST", signal: mine.signal, headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ ws: ws.id, chat: id, path: here ? `/tasks/${here.id}` : path, ...body }) });
      if (!res.ok || !res.body) return back(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "The AI could not answer. Please try again.");
      const from = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (let rest = ""; ; ) {
        const { done, value } = await from.read();
        if (done) break;
        const lines = (rest + value).split("\n");
        rest = lines.pop()!;
        for (const l of lines) {
          const n = JSON.parse(l) as AskNews;
          if (mine.signal.aborted) return;
          if (n.t === "start") { chat = n.chat; setId(n.chat); }
          else if (n.t === "look") setNow((x) => x && { ...x, looks: [...new Set([...x.looks, n.what])] });
          else if (n.t === "text") setNow((x) => x && { ...x, text: n.text });
          else if (n.t === "done") { setShown(n.shown); announceChange(); }
          else if (n.t === "end") { over = true; setShown(n.shown); setWaits(n.waits); setNow(null); }
          else if (n.t === "failed") { over = true; setShown(n.shown); setError(n.error === "Stopped" ? "" : n.error); setNow(null); }
        }
      }
    } catch {
      if (mine.signal.aborted) return;
      if (!chat) return back("No connection. Please try again.");
    }
    pastReload();
    // The connection ended before the answer did: it goes on without us.
    if (!over && chat && !mine.signal.aborted) void follow(chat);
  };
  const stop = () => { if (id) void fetch("/api/ask", { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ chat: id }) }).catch(() => {}); };
  const ask = () => { const t = text.trim(); if (t && !now) void send({ text: t }); };

  return (
    <div className="flex h-[85dvh] min-h-0 flex-col md:h-full" data-ask>
      <div className="flex min-h-12 shrink-0 items-center gap-1 border-b border-line py-2 pr-2 pl-4">
        <Sparkles size={15} className="text-faint" />
        <h2 className="ml-1 min-w-0 flex-1 text-[13px] font-medium">Ask AI</h2>
        {past.data?.length ? <Menu label="Earlier chats" icon={<History size={15} />} items={past.data.map((c) => ({ label: c.title || "Chat", icon: <MessageCircle size={14} />, onClick: () => start(c.id) }))} /> : null}
        {shown.length ? <IconButton label="New chat" onClick={() => start(null)}><Plus size={15} /></IconButton> : null}
        <IconButton label="Close" align="end" onClick={onClose}><X size={15} /></IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4" role="log" aria-label="Chat">
        {!shown.length && !now ? (
          <div className="space-y-4">
            <p className="text-[13px] text-muted">Ask about tasks, projects, time, clients and payments. It sees only what you can see, and it asks you before it changes a task.</p>
            <ul className="space-y-1.5">{EXAMPLES.map((e) => <li key={e}><button type="button" onClick={() => { setText(e); box.current?.focus(); }} className="w-full rounded-md border border-line px-3 py-2 text-left text-[13px] transition-colors hover:bg-hover">{e}</button></li>)}</ul>
          </div>
        ) : null}
        <ol className="space-y-4">
          {shown.map((s, i) => (
            <li key={i}>
              {s.who === "you" ? <p className="ml-8 w-fit max-w-full justify-self-end rounded-lg bg-pressed px-3 py-2 text-[13px] whitespace-pre-wrap wrap-anywhere">{s.text}</p>
                : s.who === "ai" ? <Said text={s.text} looked={s.looked} />
                : <Plan plan={s} asking={waits && i === shown.length - 1 && !now} onAnswer={(yes) => void send({ yes, call: s.call })} />}
            </li>
          ))}
          {now ? (
            <li>
              {now.text ? <Said text={now.text} /> : null}
              <p role="status" className="mt-1 flex items-center gap-2 text-[12px] text-muted"><Loader size={3} className="text-faint" />{now.looks.length ? `Looking at: ${now.looks.join(", ").toLowerCase()}` : "Thinking"}</p>
            </li>
          ) : null}
        </ol>
        {error ? <p role="alert" className="mt-4 text-[13px] text-danger">{error}</p> : null}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="shrink-0 border-t border-line p-3">
        <div className="flex items-end gap-2 rounded-lg border border-line-strong bg-panel py-1.5 pr-1.5 pl-3 focus-within:border-brand">
          <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(6, Math.max(1, text.split("\n").length))} maxLength={8000} aria-label="Your question" placeholder={waits ? "Say yes above, or write what to change" : "Ask, or say what to change"}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(); } }}
            className="field-sizing-content max-h-40 min-h-7 min-w-0 flex-1 resize-none bg-transparent py-1 text-[13px] text-ink outline-none placeholder:text-faint" />
          {now ? <IconButton label="Stop" align="end" onClick={stop}><StopSquare size={15} /></IconButton> : <IconButton label="Send" align="end" type="submit" disabled={!text.trim()}><ArrowUp size={15} /></IconButton>}
        </div>
      </form>
    </div>
  );
}

function Words({ line }: { line: string }) {
  return pieces(line, window.location.origin).map((p, i) => {
    const t = p.to ? <Link href={p.to} className="text-brand underline-offset-2 hover:underline">{p.text}</Link> : p.text;
    return p.bold ? <strong key={i} className="font-medium">{t}</strong> : <span key={i}>{t}</span>;
  });
}
function Said({ text, looked }: { text: string; looked?: string[] }) {
  return (
    <div className="space-y-2 text-[13px] leading-relaxed wrap-anywhere">
      {blocks(text).map((b, i) => b.kind === "table" ? (
        <div key={i} className="overflow-x-auto rounded-md border border-line">
          <table className="w-full text-left text-[12px] wrap-break-word">
            <thead><tr>{b.rows[0]!.map((c, j) => <th key={j} scope="col" className="border-b border-line px-2.5 py-1.5 font-medium whitespace-nowrap text-muted">{c}</th>)}</tr></thead>
            <tbody>{b.rows.slice(1).map((r, j) => <tr key={j} className="border-b border-line-light last:border-0">{r.map((c, k) => <td key={k} className="min-w-18 px-2.5 py-1.5 align-top"><Words line={c} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : b.kind === "head" ? <h3 key={i} className="font-medium"><Words line={b.line} /></h3>
        : b.kind === "item" ? <p key={i} className="flex gap-2"><span className="min-w-3 shrink-0 text-faint">{b.mark}</span><span className="min-w-0"><Words line={b.line} /></span></p>
        : <p key={i}><Words line={b.line} /></p>)}
      {looked?.length ? <p className="text-[12px] text-faint">Looked at: {looked.join(", ").toLowerCase()}</p> : null}
    </div>
  );
}

const words = (what: string, v: unknown): string => {
  const one = (x: unknown) => (what === "Assignees" ? nameFromEmail(String(x)) : what === "Priority" ? String(x).replace(/^./, (c) => c.toUpperCase()) : String(x));
  return v == null || v === "" || (Array.isArray(v) && !v.length) || (what === "Priority" && v === "none") ? "Empty" : Array.isArray(v) ? v.map(one).join(", ") : one(v);
};
function Plan({ plan, asking, onAnswer }: { plan: Extract<Shown, { who: "plan" }>; asking: boolean; onAnswer: (yes: boolean) => void }) {
  const [all, setAll] = useState(false);
  const n = plan.say.length, done = plan.state === "done";
  const name = `${VERB[plan.kind][done ? 1 : 0]} ${n === 1 ? "a task" : `${n} tasks`}`;
  const list = all ? plan.say : plan.say.slice(0, 6);
  return (
    <section aria-label={name} className="overflow-hidden rounded-lg border border-line-strong text-[13px]">
      <div className="flex min-h-9 items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <h3 className="font-medium">{name}</h3>
        {done ? <Badge tone="green">Done</Badge> : plan.state === "no" ? <Badge>Not done</Badge> : plan.state === "failed" ? <Badge tone="red">Didn&apos;t work</Badge> : null}
      </div>
      <ul className="divide-y divide-line-light">{list.map((s, i) => <li key={i} className="px-3 py-2"><One s={s} fresh={plan.kind === "create"} to={s.id ?? (plan.ids?.length === n ? plan.ids[i] : null)} /></li>)}</ul>
      {n > list.length ? <button type="button" onClick={() => setAll(true)} className="w-full border-t border-line px-3 py-2 text-left text-muted hover:bg-hover">Show {n - list.length} more</button> : null}
      {plan.error ? <p className="border-t border-line px-3 py-2 text-danger">{plan.error}</p> : null}
      {asking ? <div className="flex gap-2 border-t border-line px-3 py-2.5"><Button onClick={() => onAnswer(true)}><Check size={14} />Yes, do it</Button><Button variant="ghost" onClick={() => onAnswer(false)}>No</Button></div> : null}
    </section>
  );
}
function One({ s, fresh, to }: { s: Say; fresh: boolean; to?: string | null }) {
  const now = (l: Line) => <span className="whitespace-pre-wrap wrap-anywhere">{words(l.what, l.now)}</span>;
  return (
    <>
      <p className="font-medium wrap-anywhere">{to ? <Link href={`/tasks/${to}`} className="hover:underline">{s.title}</Link> : s.title}</p>
      {s.text ? <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{s.text}</p> : null}
      {s.lines?.length ? (
        <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[12px]">
          {s.lines.map((l) => <div key={l.what} className="contents"><dt className="text-muted">{l.what}</dt><dd>{fresh || l.what === "Added to description" ? now(l) : <><span className="text-faint line-through wrap-anywhere"><span className="sr-only">Was </span>{words(l.what, l.was).slice(0, 200)}</span> <span aria-hidden className="text-faint">→</span> {now(l)}</>}</dd></div>)}
        </dl>
      ) : null}
    </>
  );
}
