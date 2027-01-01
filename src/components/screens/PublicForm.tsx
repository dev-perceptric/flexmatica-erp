"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useDb } from "../Db";
import { Ask, FormSheet, rowsOf, type Files } from "../forms/FormView";
import { ArrowLeft, ArrowRight, CalendarCheck, Check, CircleAlert } from "../Icons";
import { Loader } from "../Loader";
import { Empty, Loading, useLoad } from "../ui";
import type { Style } from "@/lib/brand";
import { fmtDay } from "@/lib/format";
import { check, checkAll, isBlank, isText, questions, safeUrl, UTM, walk, whoIs, type Answers, type Field, type Form, type Source } from "@/lib/forms/schema";
import type { OpenLink } from "@/lib/meetings";
import type { OpenForm } from "@/lib/openForm";
import { withRetry } from "@/lib/retry";
import { clock, Facts, fullDay, send, TimePicker } from "./bookBits";

/** `began` and `once` stay with the answers: the same visit goes on after a reload, and sending it again is still one submission. */
type Kept = { answers: Answers; names: Record<string, string>; began?: number; once?: string };
const none = () => () => {};

/** The page behind a form's link: a lead form anyone can fill in, or one client's own. `embed` is inside another website, and
 *  `bare` leaves out the card, to sit in its page. */
export function PublicForm({ door, open, style, embed = false, bare = false }: { door: string; open: OpenForm; style: Style; embed?: boolean; bare?: boolean }) {
  // Answers stay in this tab, so a reload or a wrong turn doesn't lose them. A client's are kept on the server.
  // Not by version: what they typed is still theirs after the agency publishes a change.
  const key = `form:${door}`;
  const kept = useSyncExternalStore(none, () => (open.kind === "lead" ? read(key) : null), () => null);
  if (open.state !== "open")
    return (
      <main className={embed ? "py-6" : "f-page min-h-dvh"} data-style={embed ? undefined : "modern"}>
        <Empty compact={embed} figure="padlock" title={open.state === "answered" ? "Answers already received" : open.state === "early" && open.opens_on ? `Opening on ${fmtDay(open.opens_on)}` : "Form closed"}>
          {open.state === "answered" ? `${open.agency} has your answers.` : `Please contact ${open.agency} for more information.`}
        </Empty>
      </main>
    );
  const start: Kept = open.kind === "lead" ? (kept ? restored(kept, open.form) : { answers: {}, names: {} }) : { answers: open.answers ?? {}, names: Object.fromEntries(open.files.map((f) => [f.id, f.name])) };
  const run = <Run key={kept ? "kept" : "new"} door={door} open={open} style={style} embed={embed} bare={bare} start={start} storage={key} />;
  return embed ? <main>{run}</main> : <main className="f-page h-dvh overflow-y-auto overscroll-contain bg-canvas" data-style={style}><div className="mx-auto w-full max-w-[680px] px-3 py-4 sm:px-6 sm:py-10">{run}</div></main>;
}
/** What was typed before, for the questions the form still has. */
function restored(raw: string, form: Form): Kept {
  const k = JSON.parse(raw) as Kept;
  const ids = new Set(questions(form).map((q) => q.id));
  // Without a time it was kept before times were, so it isn't a program filling in the form.
  return { ...k, began: k.began ?? 0, answers: Object.fromEntries(Object.entries(k.answers).filter(([id]) => ids.has(id))) };
}
function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The form as visitors get it, for the builder's preview. Nothing is sent or saved. */
export function TestForm({ form, style, agency, logo, meeting }: { form: OpenForm["form"]; style: Style; agency: string; logo: string | null; meeting: string | null }) {
  return <Run test door="" storage="" embed={false} bare={false} style={style} start={{ answers: {}, names: {} }} open={{ name: "", kind: "lead", version: 0, form, state: "open", opens_on: null, agency, logo, client: null, answers: null, files: [], meeting }} />;
}

const same = (a: unknown, b: unknown) => (isBlank(a) && isBlank(b)) || JSON.stringify(a) === JSON.stringify(b);

type View = { key: string; step: number; title: string; fields: Field[] };

function Run({ door, open, style, embed, bare, start, storage, test = false }: { door: string; open: OpenForm; style: Style; embed: boolean; bare: boolean; start: Kept; storage: string; test?: boolean }) {
  const { form } = open;
  const [answers, setAnswers] = useState<Answers>(start.answers);
  const [names, setNames] = useState(start.names);
  const [at, setAt] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [began] = useState(() => start.began ?? Date.now());
  const [once] = useState(() => start.once ?? crypto.randomUUID());
  const box = useRef<HTMLDivElement>(null);
  const trap = useRef<HTMLInputElement>(null);
  const path = `/api/forms/${door}`;

  const views = useMemo(() => {
    const { path: steps, shown } = walk(form, answers);
    return steps.flatMap((i): View[] => {
      const s = form.steps[i]!;
      const fields = s.fields.filter((f) => shown.has(f.id));
      if (form.mode === "page") return [{ key: s.id, step: i, title: s.title, fields }];
      // One question at a time: words between questions go with the question after them.
      const out: View[] = [];
      let words: Field[] = [];
      for (const f of fields) {
        words.push(f);
        if (!isText(f.type)) { out.push({ key: f.id, step: i, title: "", fields: words }); words = []; }
      }
      if (words.length) { if (out.length) out.at(-1)!.fields.push(...words); else out.push({ key: s.id, step: i, title: "", fields: words }); }
      return out;
    });
  }, [form, answers]);
  const n = Math.max(0, views.findIndex((v) => v.key === at));
  const view = views[n]!;
  const last = n === views.length - 1;
  const big = form.mode === "screens";

  // Counted once a page is really on someone's screen, never when a mail program opens the link by itself.
  const counted = useRef(new Set<string>());
  const step = form.steps[view.step]!.id;
  useEffect(() => {
    if (test) return;
    for (const s of ["view", step]) {
      if (counted.current.has(s)) continue;
      counted.current.add(s);
      void send(`${path}/seen`, { step: s }).catch(() => {});
    }
  }, [path, step, test]);

  // A client may have the form open twice. Only what changed here goes up, and what changed elsewhere comes back, except in a
  // question that's being answered here.
  const sent = useRef<Answers>(start.answers);
  const line = useRef<Promise<void>>(Promise.resolve());
  const sync = useRef<(leaving?: boolean) => void>(() => {});
  const latest = useRef(answers);
  useEffect(() => { latest.current = answers; });
  useEffect(() => {
    const put = (leaving: boolean) => {
      const [base, now] = [sent.current, latest.current];
      const changed = Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(now)])].flatMap((k) => (same(base[k], now[k]) ? [] : [[k, now[k] ?? null]])));
      if (leaving && !Object.keys(changed).length) return null;
      sent.current = { ...base, ...changed };
      return { base, changed, res: fetch(`${path}/keep`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changed }) }) };
    };
    sync.current = (leaving = false) => {
      if (leaving) return void put(true)?.res.catch(() => {});
      // One after another, so an older reply never undoes something newer.
      line.current = line.current.then(async () => {
        const { base, changed, res } = put(false)!;
        const mine = sent.current;
        try {
          const r = await res;
          if (!r.ok) throw new Error();
          const { answers: theirs, files: had = [] } = (await r.json()) as { answers?: Answers; files?: { id: string; name: string }[] };
          // They left the page meanwhile, and what went up then is newer than this.
          if (!theirs || sent.current !== mine) return;
          sent.current = theirs;
          setNames((n) => (had.every((f) => n[f.id]) ? n : { ...n, ...Object.fromEntries(had.map((f) => [f.id, f.name])) }));
          setAnswers((a) => {
            const news = [...new Set([...Object.keys(theirs), ...Object.keys(mine)])].filter((k) => same(a[k], mine[k]) && !same(theirs[k], mine[k]));
            return news.length ? { ...a, ...Object.fromEntries(news.map((k) => [k, theirs[k]])) } : a;
          });
        } catch {
          // It goes again with the next change.
          sent.current = { ...sent.current, ...Object.fromEntries(Object.keys(changed).map((k) => [k, base[k]])) };
        }
      });
    };
  }, [path]);

  // Kept a moment after each change, and when they leave.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    if (done || test) return;
    if (open.kind === "lead") {
      try { sessionStorage.setItem(storage, JSON.stringify({ answers, names, began, once })); } catch { /* A browser that keeps nothing. */ }
      return;
    }
    const t = setTimeout(() => sync.current(), 700);
    const leave = () => { clearTimeout(t); sync.current(true); };
    window.addEventListener("pagehide", leave);
    return () => { clearTimeout(t); window.removeEventListener("pagehide", leave); };
  }, [answers, names, done, open.kind, storage, test, began, once]);

  const both = open.kind === "client" && !test && !done;
  useEffect(() => {
    if (!both) return;
    const back = () => { if (document.visibilityState === "visible") sync.current(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [both]);

  // Tells the website around it how tall it is (lib/forms/embed.ts).
  useEffect(() => {
    if (!embed || !box.current) return;
    const el = box.current;
    const tell = () => window.parent.postMessage({ flexmatica: "size", height: Math.ceil(el.getBoundingClientRect().height) }, "*");
    const ro = new ResizeObserver(tell);
    ro.observe(el);
    return () => ro.disconnect();
  }, [embed]);

  const set = (id: string, v: unknown) => {
    setAnswers((a) => ({ ...a, [id]: v }));
    setProblem("");
    if (errors[id]) setErrors((now) => Object.fromEntries(Object.entries(now).filter(([k]) => k !== id)));
  };
  const files: Files = {
    names,
    add: async (list) => {
      const made: { id: string; name: string }[] = [];
      for (const f of list) {
        if (test) { made.push({ id: crypto.randomUUID(), name: f.name }); continue; }
        const body = new FormData();
        body.append("file", f);
        const res = await fetch(`${path}/file`, { method: "POST", body }).catch(() => null);
        const data = (await res?.json().catch(() => null)) as { id?: string; name?: string; error?: string } | null;
        if (!res?.ok || !data?.id) throw new Error(data?.error ?? "Connection problem. Please try again.");
        made.push({ id: data.id, name: data.name! });
      }
      setNames((now) => ({ ...now, ...Object.fromEntries(made.map((m) => [m.id, m.name])) }));
      return made.map((m) => m.id);
    },
  };

  const show = (key: string, focus = "") => {
    setAt(key);
    requestAnimationFrame(() => {
      const q = focus ? box.current?.querySelector<HTMLElement>(`[data-q="${focus}"]`) : null;
      if (q) {
        q.scrollIntoView({ block: "center", behavior: "smooth" });
        q.querySelector<HTMLElement>("input,textarea,button")?.focus({ preventScroll: true });
      } else {
        if (embed) window.parent.postMessage({ flexmatica: "top" }, "*");
        else box.current?.closest("main")?.scrollTo({ top: 0 });
        // One question at a time is answered from the keyboard, so the next one is ready for typing.
        if (big) box.current?.querySelector<HTMLElement>("[data-q] :is(input:not([type=file]),textarea)")?.focus({ preventScroll: true });
      }
    });
  };
  async function next(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const wrong = Object.fromEntries(view.fields.flatMap((f) => { const x = isText(f.type) ? null : check(f, answers[f.id]).error; return x ? [[f.id, x]] : []; }));
    setErrors(wrong);
    if (Object.keys(wrong).length) return show(view.key, Object.keys(wrong)[0]);
    if (!last) return show(views[n + 1]!.key);
    if (test) { setDone(true); return show(""); }
    setBusy(true);
    setProblem("");
    try {
      const r = await send<{ done?: true; errors?: Record<string, string> }>(`${path}/submit`, { once, answers, version: open.version, trap: trap.current?.value ?? "", took: Date.now() - began, source: sourceOf(embed) });
      if (r.errors) {
        setErrors(r.errors);
        setBusy(false);
        const id = Object.keys(r.errors)[0]!;
        return show((views.find((v) => v.fields.some((f) => f.id === id)) ?? view).key, id);
      }
      try { sessionStorage.removeItem(storage); } catch { /* Nothing was kept. */ }
      const url = form.after.kind === "redirect" ? safeUrl(form.after.url) : null;
      if (url && !embed) return window.location.assign(url);
      if (url) window.parent.postMessage({ flexmatica: "go", url }, "*");
      setDone(true);
      show("");
    } catch (x) {
      setProblem((x as Error).message);
      setBusy(false);
    }
  }

  const sheet = (progress: number | null, body: React.ReactNode) => <div ref={box}><FormSheet style={style} bare={bare} agency={open.agency} logo={form.logo ? open.logo : false} progress={progress}>{body}</FormSheet></div>;
  if (done) return sheet(null, <After open={open} answers={answers} test={test} />);
  const button = last ? form.button : "Next";
  return sheet(
    form.progress && views.length > 1 ? (n + 1) / views.length : null,
    <form onSubmit={(e) => void next(e)} noValidate>
      {n === 0 && (form.title || form.intro) ? (
        <header className="mb-7">
          {form.title ? <h1 className="f-title">{form.title}</h1> : null}
          {form.intro ? <p className="f-intro">{form.intro}</p> : null}
        </header>
      ) : null}
      <div key={view.key} className="stage-in">
        {view.title ? <h2 className="f-step mb-5">{view.title}</h2> : null}
        <div className="f-fields">
          {(big ? view.fields.map((f) => [f]) : rowsOf(view.fields)).map((row) => (
            <div key={row[0]!.id} className="f-row" data-two={row.length > 1 || undefined}>
              {row.map((f) => <Ask key={f.id} f={f} big={big} value={answers[f.id]} error={errors[f.id]} onChange={(v) => set(f.id, v)} files={files} />)}
            </div>
          ))}
        </div>
      </div>
      {/* Only programs that fill in everything see this one. */}
      <input ref={trap} name="fax_line" tabIndex={-1} autoComplete="off" aria-hidden className="f-native" />
      {problem ? <p role="alert" className="f-error rise mt-5"><CircleAlert size={14} /> {problem}</p> : null}
      <div className="mt-7 flex flex-wrap items-center justify-between gap-2">
        {n > 0 ? <button type="button" className="f-back" onClick={() => show(views[n - 1]!.key)}><ArrowLeft size={16} /> Back</button> : <span />}
        <button type="submit" className="f-go" disabled={busy}>
          {busy ? <Loader size={4} /> : null} {button} {last ? null : <ArrowRight size={16} />}
        </button>
      </div>
    </form>,
  );
}

/** Where they came from. Inside a website, its script passes the page's own address along (lib/forms/embed.ts). */
function sourceOf(embed: boolean): Source {
  const here = new URLSearchParams(window.location.search);
  const get = (k: string) => here.get(k) ?? undefined;
  const utm = Object.fromEntries(UTM.flatMap((k) => (here.get(k) ? [[k, here.get(k)!]] : [])));
  return embed ? { page: get("page"), referrer: get("ref"), way: get("way") === "popup" ? "popup" : "website", ...utm } : { page: window.location.href, referrer: document.referrer, way: here.get("via") === "qr" ? "qr" : "link", ...utm };
}

const Tick = () => <span className="f-done pop-once draw-check"><Check size={24} /></span>;

const Later = () => <p className="f-intro rise [--d:50ms]">We will contact you to find a time.</p>;

function After({ open, answers, test }: { open: OpenForm; answers: Answers; test: boolean }) {
  const { after } = open.form;
  const words = after.kind === "redirect" ? (
    <>
      <Tick />
      <h1 className="f-title rise mt-5">Thank you</h1>
      <p className="f-intro rise [--d:50ms]">Continue to <a className="underline" target="_top" href={safeUrl(after.url) ?? undefined}>{after.url}</a></p>
    </>
  ) : (
    <>
      <Tick />
      <h1 className="f-title rise mt-5">{after.title || "Thank you"}</h1>
      {/* Without the calendar its words make no sense. */}
      {after.kind === "meeting" && !open.meeting ? <Later /> : after.text ? <p className="f-intro rise [--d:50ms]">{after.text}</p> : null}
    </>
  );
  if (after.kind !== "meeting" || !open.meeting) return words;
  const who = whoIs(open.form, checkAll(open.form, answers).values);
  return (
    <>
      {words}
      <Book test={test} slug={open.meeting} who={{ name: who.name ?? "", email: who.email ?? "", phone: who.phone ?? "", company: who.company ?? "" }} />
    </>
  );
}

/** A time to talk, right after the form. What they typed there is already filled in. */
function Book({ slug, test, who: known }: { slug: string; test: boolean; who: { name: string; email: string; phone: string; company: string } }) {
  const sb = useDb();
  const [tz] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const link = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("book_open", { p_slug: slug }));
    if (error) throw new Error(error.message);
    return { link: data as OpenLink | null };
  }, `book:${slug}`);
  const [who, setWho] = useState(known);
  const [start, setStart] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const l = link.data?.link;
  if (link.error || (link.data && !l)) return <Later />;
  if (!l) return <div className="mt-8 rounded-lg bg-panel p-5"><Loading /></div>;
  const ask = ([["name", "Full name", "name", "text"], ["email", "Email address", "email", "email"], ["phone", "Phone number", "tel", "tel"]] as const).filter(([k]) => (k === "phone" ? l.place === "phone" : true));
  async function book(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setToken((await send<{ token: string }>(`/api/book/${slug}`, { ...who, note: "", start, timezone: tz })).token);
    } catch (x) {
      setError((x as Error).message);
      if (/no longer available/.test((x as Error).message)) { setStart(null); setVersion((v) => v + 1); }
    }
    setBusy(false);
  }
  return (
    <section aria-label="Meeting" className="rise mt-8 rounded-lg bg-panel p-5 text-ink shadow-card [--d:100ms]">
      <h2 className="flex items-center gap-2 text-[16px] font-semibold"><CalendarCheck size={18} /> {token ? "Meeting confirmed" : l.title}</h2>
      {start !== null ? <p className="mt-2 text-[14px] font-medium">{fullDay(start, tz)}, {clock(start, tz)} to {clock(start + l.minutes * 60_000, tz)}</p> : null}
      <div className="mt-3"><Facts minutes={l.minutes} place={l.place} where={l.place_at} tz={tz} /></div>
      {error ? <p role="alert" className="f-error rise mt-4"><CircleAlert size={14} /> {error}</p> : null}
      {token ? (
        <a className="f-go mt-5" href={`/book/m/${token}`} target="_blank" rel="noreferrer">Meeting details</a>
      ) : start === null ? (
        <div className="mt-5 border-t border-line-light pt-5"><TimePicker path={`/api/book/${slug}`} tz={tz} version={version} onPick={(s) => { setStart(s); setError(""); }} /></div>
      ) : (
        <form onSubmit={(e) => void book(e)} noValidate className="mt-5 space-y-4">
          {ask.map(([k, label, fill, type]) => (
            <div key={k}><label className="f-label" htmlFor={`b-${k}`}>{label}</label><input id={`b-${k}`} type={type} autoComplete={fill} maxLength={200} value={who[k]} onChange={(e) => { setWho({ ...who, [k]: e.target.value }); setError(""); }} className="f-box" /></div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className="f-back" onClick={() => setStart(null)}><ArrowLeft size={16} /> Back</button>
            <button type="submit" className="f-go" disabled={busy || test}>{busy ? <Loader size={4} /> : null} Confirm meeting</button>
          </div>
        </form>
      )}
    </section>
  );
}
