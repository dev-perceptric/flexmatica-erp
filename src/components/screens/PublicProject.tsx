"use client";

import { useRef, useState } from "react";
import { useDb } from "../Db";
import { Check, CheckSquare, ChevronDown, CircleDashed, Clock, Ban, Megaphone, MessageCircle, Paperclip, Plus, Send, TrayIcon, X } from "../Icons";
import { Modal } from "../Overlay";
import { AgencyMark } from "../QuotePaper";
import { HEAD, PAPER } from "../SignForm";
import { Badge, Button, Empty, ErrorNote, Field, IconButton, Input, Notice, TextArea, timeAgo, useLoad } from "../ui";
import { CLIENT_KINDS, standing, type ClientPage, type ClientTask } from "@/lib/clients";
import { fmtDay } from "@/lib/format";
import { MAX } from "@/lib/forms/schema";
import { UPLOADS } from "@/lib/openForm";
import { withRetry } from "@/lib/retry";
import { Waiting } from "./publicBits";

// A project as its client sees it, on the project's private link or as a signed-in guest.

/** Sends to the project's door, as whoever is signed in when it's a guest. */
type Post = <T>(what: string, body: object | FormData) => Promise<T>;
export const poster = (door: string, bearer?: () => Promise<string | undefined>): Post => async <T,>(what: string, body: object | FormData) => {
  const file = body instanceof FormData;
  const token = await bearer?.();
  const res = await fetch(`/api/client/${door}/${what}`, { method: "POST", headers: { ...(file ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: file ? body : JSON.stringify(body) }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as (T & { error?: string }) | null;
  if (res?.ok && data) return data;
  throw new Error(data?.error ?? "Connection problem. Please try again.");
};

export function ClientLink({ token }: { token: string }) {
  const sb = useDb();
  const open = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("client_open", { p_token: token }));
    if (error) throw new Error(error.message);
    return { page: data as ClientPage | null };
  }, `client:${token}`);
  if (!open.data) return <Waiting error={open.error} reload={open.reload} />;
  if (!open.data.page) return <main className="min-h-dvh bg-panel"><Empty figure="padlock" title="This page isn't available">Please ask the agency for a new link.</Empty></main>;
  return (
    <main className="h-dvh overflow-y-auto overscroll-contain bg-canvas">
      <div className="mx-auto w-full max-w-[720px] space-y-4 px-3 py-4 sm:px-6 sm:py-10"><ClientProject p={open.data.page} post={poster(token)} named reload={open.reload} /></div>
    </main>
  );
}

const WHO = "client:who";
type Me = { name: string; email: string };
const whoIs = (): Me => { try { return { name: "", email: "", ...(JSON.parse(localStorage.getItem(WHO) ?? "{}") as Partial<Me>) }; } catch { return { name: "", email: "" }; } };
const keepMe = (me: Me) => { try { localStorage.setItem(WHO, JSON.stringify(me)); } catch { /* A browser that keeps nothing. */ } };

const ICON = { doing: <Clock size={15} className="text-signal" />, todo: <CircleDashed size={15} className="text-faint" />, done: <Check size={15} className="text-success" />, cancelled: <Ban size={15} className="text-faint" /> };

/** `named`: whoever writes says who they are. A guest is known already. */
export function ClientProject({ p, post, named = false, reload }: { p: ClientPage; post: Post; named?: boolean; reload: () => void }) {
  const [asking, setAsking] = useState(false);
  const [all, setAll] = useState(false);
  const share = p.progress?.total ? Math.round((p.progress.done / p.progress.total) * 100) : 0;
  const finished = p.tasks?.filter((t) => t.kind === "done" || t.kind === "cancelled") ?? [];
  return (
    <>
      {p.closed ? <Notice message="This project is finished, so this page can only be read." /> : null}
      <article className={PAPER}>
        <AgencyMark name={p.agency} logo={p.logo} />
        <div>
          <h1 className="brand-head text-[22px] leading-tight font-semibold wrap-anywhere">{p.project}</h1>
          {p.progress?.total ? (
            <div className="mt-4">
              <div className="flex justify-between gap-3 text-[13px]"><span className="text-muted">Progress</span><span className="tabular-nums">{p.progress.done} of {p.progress.total} done</span></div>
              <div role="img" aria-label={`${share}% done`} className="mt-1.5 h-2 overflow-hidden rounded-full bg-hover"><div className="h-full rounded-full bg-signal" style={{ width: `${share}%` }} /></div>
            </div>
          ) : null}
        </div>
        {p.asks ? <Button onClick={() => setAsking(true)}><Plus size={14} /> New request</Button> : null}
      </article>
      {p.sees ? (
        <article className={PAPER}>
          <h2 className={HEAD}><CheckSquare /> Tasks</h2>
          {p.tasks?.length ? null : <p className="text-[14px] text-muted">Nothing to show yet. Tasks appear here once {p.agency} shares them.</p>}
          {CLIENT_KINDS.map((k) => {
            const rows = p.tasks?.filter((t) => t.kind === k.value) ?? [];
            const shown = k.value === "done" && !all ? rows.slice(0, 10) : rows;
            return rows.length ? (
              <section key={k.value} aria-label={k.label}>
                <h3 className="text-[13px] text-muted">{k.label}</h3>
                <ul className="mt-1 divide-y divide-line-light">{shown.map((t) => <Task key={t.id} t={t} p={p} post={post} named={named} reload={reload} />)}</ul>
              </section>
            ) : null;
          })}
          {!all && finished.filter((t) => t.kind === "done").length > 10 ? <Button variant="ghost" onClick={() => setAll(true)}>Show all finished tasks</Button> : null}
        </article>
      ) : null}
      {p.requests.length || (!p.sees && p.asks) ? (
        <article className={PAPER}>
          <h2 className={HEAD}><TrayIcon /> Requests</h2>
          {p.requests.length ? (
            <ul className="divide-y divide-line-light">
              {p.requests.map((r) => (
                <li key={r.id} className="py-3 text-[14px]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="min-w-0 flex-1 font-medium wrap-anywhere">{r.title}</span><Badge tone={standing(r).tone}>{standing(r).label}</Badge></div>
                  {r.quote?.token && r.quote.state !== "expired" ? <p className="mt-1"><a href={`/q/${r.quote.token}`} className="text-signal hover:underline">Open the quote</a></p> : null}
                  {r.reason ? <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{r.reason}</p> : null}
                  <p className="mt-0.5 text-[12px] text-muted">{timeAgo(r.at)}</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-[14px] text-muted">Nothing yet. What you ask for shows up here, with the answer.</p>}
        </article>
      ) : null}
      {asking ? <Ask agency={p.agency} post={post} named={named} onClose={() => setAsking(false)} onSent={() => { setAsking(false); reload(); }} /> : null}
    </>
  );
}

function Task({ t, p, post, named, reload }: { t: ClientTask; p: ClientPage; post: Post; named: boolean; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const n = t.comments.length;
  const more = n > 0 || p.talks;
  const late = t.due && t.due < p.today && t.kind !== "done" && t.kind !== "cancelled";
  const line = (
    <>
      <span className="mt-0.5 shrink-0">{ICON[t.kind]}</span>
      <span className={`min-w-0 flex-1 wrap-anywhere ${t.kind === "cancelled" ? "text-muted line-through" : ""}`}>{t.title}</span>
      {n ? <span className="flex shrink-0 items-center gap-1 text-[13px] text-muted" aria-label={`${n} comments`}><MessageCircle size={13} />{n}</span> : null}
      {t.kind === "done" ? (t.done ? <span className="shrink-0 text-[13px] text-muted">{fmtDay(t.done)}</span> : null) : t.due ? <span className={`shrink-0 text-[13px] ${late ? "text-danger" : "text-muted"}`}>Due {fmtDay(t.due)}</span> : null}
      {more ? <ChevronDown size={14} className={`mt-0.5 shrink-0 text-faint ${open ? "rotate-180" : ""}`} /> : null}
    </>
  );
  return (
    <li className="text-[14px]">
      {more ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 rounded-md py-2.5 text-left outline-none focus-visible:shadow-focus">{line}</button> : <div className="flex items-start gap-3 py-2.5">{line}</div>}
      {open ? (
        <div className="space-y-3 pb-4 pl-7">
          {t.comments.map((c) => (
            <div key={c.id}>
              <p className="text-[12px] text-muted"><span className="font-medium text-ink">{c.by ?? p.agency}</span> {timeAgo(c.at)}</p>
              <p className="whitespace-pre-wrap wrap-anywhere">{c.body}</p>
            </div>
          ))}
          {p.talks ? <Say task={t.id} post={post} named={named} onSent={reload} /> : null}
        </div>
      ) : null}
    </li>
  );
}

function Say({ task, post, named, onSent }: { task: string; post: Post; named: boolean; onSent: () => void }) {
  const [me, setMe] = useState(whoIs);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const trap = useRef<HTMLInputElement>(null);
  async function go() {
    if (busy) return;
    if (named && !me.name.trim()) return setError("Name required");
    if (!body.trim()) return setError("Write something first");
    setBusy(true);
    setError("");
    try {
      await post("comment", { task, body, name: me.name, /* From an earlier request here. The team's answer goes to it. */ email: named ? me.email : "", trap: trap.current?.value });
      if (named) keepMe(me);
      setBody("");
      onSent();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      {named ? <Input aria-label="Your name" placeholder="Your name" autoComplete="name" maxLength={120} value={me.name} onChange={(e) => setMe({ ...me, name: e.target.value })} /> : null}
      <TextArea aria-label="Comment" placeholder="Write a comment" rows={2} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
      <Trap at={trap} />
      {error ? <ErrorNote message={error} /> : null}
      <Button type="submit" busy={busy}><Send size={14} /> Send</Button>
    </form>
  );
}
/** People don't see it, so only a program fills it in. */
const Trap = ({ at }: { at: React.RefObject<HTMLInputElement | null> }) => <input ref={at} type="text" name="fax_line" tabIndex={-1} autoComplete="off" aria-hidden className="pointer-events-none absolute h-0 w-0 opacity-0" />;

function Ask({ agency, post, named, onClose, onSent }: { agency: string; post: Post; named: boolean; onClose: () => void; onSent: () => void }) {
  const [me, setMe] = useState(whoIs);
  const [v, setV] = useState({ title: "", body: "" });
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState<"send" | "file" | "">("");
  const [error, setError] = useState("");
  // The same one sent twice is one request.
  const [once] = useState(() => crypto.randomUUID());
  const input = useRef<HTMLInputElement>(null);
  const trap = useRef<HTMLInputElement>(null);
  async function add(list: File[]) {
    if (!list.length || busy) return;
    if (list.length + files.length > MAX.files) return setError(`Up to ${MAX.files} files`);
    if (list.some((f) => f.size > MAX.bytes)) return setError("Files can be up to 10 MB");
    setBusy("file");
    setError("");
    try {
      for (const f of list) { const d = new FormData(); d.set("file", f); const made = await post<{ id: string; name: string }>("file", d); setFiles((now) => [...now, made]); }
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  }
  async function go() {
    if (busy) return;
    if (!v.title.trim()) return setError("Title required");
    if (named && !me.name.trim()) return setError("Name required");
    if (named && !me.email.trim()) return setError("Email required");
    setBusy("send");
    setError("");
    try {
      await post("request", { ...v, ...me, files: files.map((f) => f.id), once, trap: trap.current?.value });
      if (named) keepMe(me);
      onSent();
    } catch (e) { setError((e as Error).message); setBusy(""); }
  }
  return (
    <Modal title="New request" onClose={onClose} submit locked={!!busy} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy === "send"} onClick={() => void go()}><Send size={14} /> Send request</Button></>}>
      <div className="space-y-4">
        <Field icon={<Megaphone />} label="What do you need?"><Input aria-label="What do you need?" autoFocus maxLength={300} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field icon={<MessageCircle />} label="Details (optional)"><TextArea aria-label="Details" rows={4} maxLength={20000} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
        <div>
          <Button variant="ghost" busy={busy === "file"} onClick={() => input.current?.click()}><Paperclip size={14} /> Add files</Button>
          <input ref={input} type="file" multiple accept={UPLOADS.join(",")} aria-label="Files" tabIndex={-1} className="hidden" onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
          {files.length ? <ul className="mt-2 text-[13px]">{files.map((f) => <li key={f.id} className="flex min-h-8 items-center gap-2"><Paperclip size={13} className="text-faint" /><span className="min-w-0 flex-1 wrap-anywhere">{f.name}</span><IconButton label={`Remove ${f.name}`} className="size-7" onClick={() => setFiles(files.filter((x) => x.id !== f.id))}><X size={13} /></IconButton></li>)}</ul> : null}
        </div>
        {named ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Your name"><Input aria-label="Your name" autoComplete="name" maxLength={120} value={me.name} onChange={(e) => setMe({ ...me, name: e.target.value })} /></Field>
            <Field label="Your email"><Input aria-label="Your email" type="email" autoComplete="email" maxLength={320} value={me.email} onChange={(e) => setMe({ ...me, email: e.target.value })} /></Field>
          </div>
        ) : null}
        <p className="text-[12px] text-muted">{agency} answers by email, and the answer shows on this page.</p>
        <Trap at={trap} />
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
