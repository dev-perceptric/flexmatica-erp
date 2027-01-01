"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Branded } from "../Branded";
import { ArrowUp, Building, CalendarClock, Check, ChevronDown, CircleAlert, Eye, FormIcon, Globe, ListOrdered, Package, Paperclip, Pencil, Refresh, Sparkles, StickyNote, StopSquare, Target, Templates, Undo } from "../Icons";
import { Loader } from "../Loader";
import { ICON } from "../ProposalEditor";
import { SlideView, type Deck } from "../Slides";
import { Button, Checkbox, Empty, ErrorNote, IconButton, Loading, must, Page, Segmented, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
import { readBrand, type Look } from "@/lib/brand";
import { fmtDay } from "@/lib/format";
import { hasContent, LAYOUT, type Slide } from "@/lib/proposal";
import { ruleOf } from "@/lib/rates";
import { same } from "@/lib/draft";
import { fillWords } from "@/lib/contracts/words";
import { serviceLine, todayIn, type Line, type Pack, SHORT } from "@/lib/quotes";
import { useKits, type Kit } from "./proposalTemplates";
import { attempt } from "./quoteBits";
import type { Service } from "./QuoteLines";
import { useWriter, type Live } from "./useWriter";

// The AI writes a proposal while the agency watches: the questions, the steps and requests for changes on the left, and the
// template turning into the client's proposal on the right.

type Brief = { goals?: string; notes?: string; ask?: string };
type Run = { id: string; kind: "build" | "change"; template: string; brief: Brief; before: Slide[]; state: "running" | "done" | "stopped" | "failed"; reply: string; missing: string[]; figures: string[]; error: string | null; /** What it wrote while a person changed the slides. Theirs stay until this is picked. */ after: Slide[] | null; created_at: string };
type Data = { quote: { id: string; number: number; title: string; status: string; lines: Line[]; packages: Pack[]; tax_bp: number; currency: string; proposal: Slide[]; companies: { id: string; name: string } }; logo: string | null; look: Look | null; services: Service[]; runs: Run[] };
/** The server gives up on a run before this. */
const LOST = 6 * 60_000;

export function BuildProposal({ id, ai }: { id: string; ai: boolean }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const rec = useLoad(async (): Promise<Data | null> => {
    const [q, w, s, r] = await Promise.all([
      sb.from("quotes").select("id, number, title, status, lines, packages, tax_bp, currency, proposal, companies(id, name)").eq("id", id).eq("workspace_id", ws.id).maybeSingle(),
      sb.from("workspaces").select("logo, brand").eq("id", ws.id).single(),
      sb.from("services").select("id, name, description, price, every, rate").eq("workspace_id", ws.id).order("created_at"),
      sb.from("proposal_runs").select("id, kind, template, brief, before, state, reply, missing, figures, error, after, created_at").eq("quote_id", id).order("created_at"),
    ]);
    if (q.error) throw new Error(q.error.message);
    if (!q.data) return null;
    const own = must(w) as { logo: string | null; brand: object | null };
    return { quote: q.data as unknown as Data["quote"], logo: own.logo, look: Object.keys(own.brand ?? {}).length ? readBrand(own.brand) : null, services: must(s) as Service[], runs: must(r) as Run[] };
  }, `build:${id}`);
  const back = { label: "Proposals", onClick: () => router.push("/proposals") };
  const d = rec.data;
  const why = !ai ? "AI is not available yet" : d && d.quote.status !== "draft" ? "Proposal already sent" : d && !d.quote.proposal.length ? "Template required" : null;
  if (!d || why)
    return (
      <Page icon={<Sparkles size={14} />} title={d ? "AI proposal" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : why ? <Empty figure="format" title={why} action={<Button onClick={() => router.push(d && !d.quote.proposal.length ? `/proposals/new?quote=${id}` : `/quotes/${id}?part=proposal`)}>{d && !d.quote.proposal.length ? "Templates" : "Open proposal"}</Button>} /> : <Loading shape="record" />}
      </Page>
    );
  return <Studio data={d} back={back} reload={rec.reload} set={(part) => rec.set((now) => (now ? { ...now, ...part, quote: { ...now.quote, ...part.quote } } : now))} />;
}

function Studio({ data, back, reload, set }: { data: Data; back: { label: string; onClick: () => void }; reload: () => void; set: (part: Partial<Omit<Data, "quote">> & { quote?: Partial<Data["quote"]> }) => void }) {
  const { sb, ws, session } = useApp();
  const router = useRouter();
  const { quote: q, runs } = data;
  const asked = useSearchParams().get("template");
  const kits = useKits();
  const w = useWriter(q.id, session.access_token);
  const [asking, setAsking] = useState(!runs.length && Boolean(asked));
  const [side, setSide] = useState<"edit" | "preview">("edit");
  // The run that's being watched, as the thread will keep it.
  const [mine, setMine] = useState<Omit<Run, "state" | "reply" | "missing" | "figures" | "error" | "after" | "id"> | null>(null);
  const [undone, setUndone] = useState<string | null>(null);
  const last = runs.at(-1);
  const [now, setNow] = useState(() => Date.now());
  const elsewhere = !w.live && last?.state === "running" && now - Date.parse(last.created_at) < LOST;
  useEffect(() => {
    if (!elsewhere) return;
    const t = setInterval(() => { setNow(Date.now()); reload(); }, 3000);
    return () => clearInterval(t);
  }, [elsewhere, reload]);
  const running = w.live?.state === "running";
  const kit: Kit | undefined = kits.all.find((k) => k.key === asked) ?? kits.all.find((k) => k.name === last?.template);

  // When a run ends, the page takes its result over: the slides at once, and the thread from the database.
  const ended = w.live && w.live.state !== "running" ? w.live.state : null;
  const settle = useRef<() => void>(() => {});
  useEffect(() => {
    settle.current = () => {
      if (ended !== "failed" && w.view.length) set({ quote: { proposal: w.view, ...(!q.title.trim() && w.live?.end ? { title: w.live.end.title } : {}) } });
      reload();
    };
  });
  useEffect(() => { if (ended) settle.current(); }, [ended]);
  const kept = ended && w.live?.run ? runs.find((r) => r.id === w.live!.run && r.state !== "running") : undefined;

  function write(kind: "build" | "change", brief: Brief, slides = q.proposal) {
    setAsking(false);
    setUndone(null);
    setMine({ kind, template: kind === "build" ? (kit?.name ?? "") : "", brief, before: slides, created_at: new Date().toISOString() });
    void w.start(kind === "build" ? { kind, template: kit?.name, guide: kit?.guide, brief } : { kind, brief: { ask: brief.ask ?? "" } });
  }
  async function build(brief: Brief, lines: Line[] | null) {
    if (lines) {
      if (!(await attempt(() => sb.from("quotes").update({ lines }).eq("id", q.id).select("id").single(), "Couldn't save the services"))) return;
      set({ quote: { lines } });
    }
    write("build", brief);
  }
  async function undo(r: Pick<Run, "before"> & { id: string }) {
    const was = r.before;
    if (!(await attempt(() => sb.from("quotes").update({ proposal: was }).eq("id", q.id).select("id").single(), "Couldn't undo it"))) return;
    w.clear();
    setUndone(r.id);
    set({ quote: { proposal: was } });
    notify("Previous version restored");
  }

  /** Puts what was written beside a person's changes in place, and keeps those a click away. */
  async function take(r: Run) {
    const was = q.proposal;
    const put = async (proposal: Slide[]) => {
      if (await attempt(() => sb.from("quotes").update({ proposal }).eq("id", q.id).select("id").single(), "Couldn't change the slides")) set({ quote: { proposal } });
    };
    await put(r.after!);
    notify("AI version in place", { label: "Undo", run: () => void put(was) });
  }

  const deck: Deck = { agency: ws.name, logo: data.logo, client: q.companies.name, title: fillWords(q.title, { client: q.companies.name, agency: ws.name }), date: fmtDay(todayIn(ws.timezone), { year: true }), lines: q.lines, packages: q.packages, taxBp: q.tax_bp, currency: q.currency };
  const live = w.live;
  const watched = live && mine ? { live, mine } : null;
  const at = running ? w.view.length : 0;
  // On a phone the slides come forward when the first one arrives.
  const [arrived, setArrived] = useState(false);
  if (arrived !== at > 0) { setArrived(at > 0); if (at) setSide("preview"); }
  const of = Math.max(q.proposal.length, at);
  const idle = !running && !elsewhere;
  const history = runs.filter((r) => (r.id === live?.run ? r === kept : true));
  return (
    <Page
      back={back}
      icon={<Sparkles size={14} />}
      title={q.title.trim() || q.companies.name}
      flush
      actions={
        <Button variant={idle && runs.some((r) => r.state === "done") ? "primary" : "ghost"} disabled={!idle} onClick={() => router.push(`/quotes/${q.id}?part=proposal`)}>
          <Pencil size={14} /> Open proposal
        </Button>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 justify-center border-b border-line p-2 lg:hidden">
          <Segmented value={side} onChange={setSide} options={[{ value: "edit", label: "Assistant", icon: <Sparkles size={14} /> }, { value: "preview", label: "Preview", icon: <Eye size={14} /> }]} />
        </div>
        <div className="min-h-0 flex-1 lg:grid lg:grid-cols-[minmax(360px,440px)_minmax(0,1fr)]">
          <section aria-label="Assistant" className={`flex h-full min-h-0 flex-col ${side === "edit" ? "" : "max-lg:hidden"}`}>
            <Thread tail={`${history.length}:${live?.state}:${live?.reads.length}:${live?.thoughts.length}:${at}:${asking}`}>
              {!history.length && !watched ? <Said chip={kit?.name}>Proposal for {q.companies.name}</Said> : null}
              {history.map((r, i) => (
                <div key={r.id} className="space-y-4">
                  <Said chip={r.kind === "build" ? r.template : undefined}>{r.kind === "build" ? <BriefWords client={q.companies.name} brief={r.brief} /> : r.brief.ask}</Said>
                  {r.state === "running" && !elsewhere ? (
                    <Failed error="Interrupted" />
                  ) : r.state === "running" ? (
                    <Row icon={<Loader size={4} className="" />}>Writing in progress</Row>
                  ) : (
                    <Result run={r} last={i === history.length - 1 && !running} undone={undone === r.id} noPrice={!q.lines.length} onTake={r.after && !same(r.after, q.proposal) ? () => void take(r) : undefined} onUndo={() => void undo(r)} />
                  )}
                  {(r.state === "failed" || (r.state === "running" && !elsewhere)) && i === history.length - 1 && !running ? <Button variant="ghost" onClick={() => write(r.kind, r.brief)}><Refresh size={14} /> Try again</Button> : null}
                </div>
              ))}
              {watched && !kept ? (
                <div className="space-y-4">
                  <Said chip={watched.mine.kind === "build" ? watched.mine.template : undefined}>{watched.mine.kind === "build" ? <BriefWords client={q.companies.name} brief={watched.mine.brief} /> : watched.mine.brief.ask}</Said>
                  <Steps live={watched.live} slides={w.view} of={of} kind={watched.mine.kind} />
                  {watched.live.state === "failed" ? <><Failed error={watched.live.error} /><Button variant="ghost" onClick={() => write(watched.mine.kind, watched.mine.brief)}><Refresh size={14} /> Try again</Button></> : null}
                </div>
              ) : null}
              {asking && idle ? <Questions data={data} onDone={(b, lines) => void build(b, lines)} /> : null}
            </Thread>
            {asking ? null : <Composer running={running} waiting={elsewhere} onStop={() => void w.stop()} onSend={(ask) => write("change", { ask })} onBuild={runs.some((r) => r.state === "done") || live ? undefined : () => setAsking(true)} />}
          </section>
          <section aria-label="Preview" className={`h-full min-h-0 border-line bg-canvas lg:border-l ${side === "preview" ? "" : "max-lg:hidden"}`}>
            <Canvas slides={q.proposal} view={running ? w.view : null} kind={mine?.kind ?? "build"} look={data.look} deck={deck} of={of} waiting={elsewhere} />
          </section>
        </div>
      </div>
    </Page>
  );
}

// The thread ----------------------------------------------------------------------------------------------------------------

/** Stays at the newest line unless the person scrolled up. */
function Thread({ tail, children }: { tail: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const low = useRef(true);
  useEffect(() => {
    const el = box.current!;
    if (low.current) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [tail]);
  return (
    <div ref={box} onScroll={(e) => { const el = e.currentTarget; low.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="min-h-0 flex-1 space-y-6 overflow-y-auto px-(--gutter) py-6">
      {children}
    </div>
  );
}

function Said({ chip, children }: { chip?: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-end pl-8">
      <div className="rise max-w-full space-y-2 rounded-xl rounded-br-sm bg-gray-soft px-3.5 py-2.5 leading-relaxed wrap-anywhere whitespace-pre-wrap">
        <div>{children}</div>
        {chip ? <span className="flex w-fit max-w-full items-center gap-1.5 rounded-md bg-panel px-2 py-1 text-[12px] text-muted shadow-card"><Templates size={12} /> <span className="min-w-0 wrap-anywhere">{chip}</span></span> : null}
      </div>
    </div>
  );
}
const short = (s: string) => (s.length > 220 ? `${s.slice(0, 220).trimEnd()}…` : s);
const BriefWords = ({ client, brief }: { client: string; brief: Brief }) => (
  <>
    <span className="font-medium">Proposal for {client}</span>
    {brief.goals ? <span className="mt-1 block">{short(brief.goals)}</span> : null}
    {brief.notes ? <span className="mt-1.5 flex items-center gap-1.5 text-muted"><StickyNote size={13} /> Call notes</span> : null}
  </>
);
const Row = ({ icon, children, faint = false }: { icon: React.ReactNode; children: React.ReactNode; faint?: boolean }) => (
  <p className={`rise flex items-start gap-2.5 ${faint ? "text-faint" : "text-muted"}`}>
    <span className="grid h-5 w-4 shrink-0 place-items-center">{icon}</span>
    <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
  </p>
);
const Failed = ({ error }: { error: string }) => <ErrorNote message={error} />;

const READ = {
  client: { icon: <Building size={14} />, say: (_: number, name?: string) => name || "Client record" },
  notes: { icon: <StickyNote size={14} />, say: (n: number) => (n === 1 ? "1 note" : `${n} notes`) },
  forms: { icon: <FormIcon size={14} />, say: (n: number) => (n === 1 ? "1 form submission" : `${n} form submissions`) },
  meetings: { icon: <CalendarClock size={14} />, say: (n: number) => (n === 1 ? "1 meeting" : `${n} meetings`) },
  brief: { icon: <Target size={14} />, say: () => "Goals and call notes" },
  website: { icon: <Globe size={14} />, say: (n: number, name?: string) => (n ? (name ?? "Website") : `${name ?? "Website"} not available`) },
};

/** What the AI read, what it's thinking about, and each slide as it gets written. */
function Steps({ live, slides, of, kind }: { live: Live; slides: Slide[]; of: number; kind: "build" | "change" }) {
  const running = live.state === "running";
  const busy = <Loader size={4} className="" />;
  const done = (i: number) => !running || i < slides.length - 1;
  const thought = live.thoughts.at(-1);
  return (
    <div role="status" className="space-y-2">
      {live.reads.map((r) => <Row key={r.what} icon={READ[r.what].icon}>{READ[r.what].say(r.n, r.name)}</Row>)}
      {live.website ? <Row icon={busy}>Website</Row> : null}
      {live.again ? <Row icon={<Refresh size={14} />}>Second attempt</Row> : null}
      {running && !slides.length && !live.website ? <Row key={thought ?? "thinking"} icon={busy}>{thought ?? "Preparing the slides"}</Row> : null}
      {slides.length && kind === "build" ? (
        <ol className="space-y-1.5 pt-2">
          {slides.map((s, i) => (
            <li key={s.id} className="rise flex items-start gap-2.5">
              <span className={`grid h-5 w-4 shrink-0 place-items-center [&_svg]:size-3.5 ${done(i) ? "text-success" : "text-faint"}`}>{done(i) ? <Check className="draw-check" /> : busy}</span>
              <span className={`min-w-0 flex-1 wrap-anywhere ${done(i) ? "" : "text-ink"}`}>{s.layout === "cover" ? "Cover" : s.heading || LAYOUT[s.layout].label}</span>
              <span className="grid h-5 place-items-center text-faint [&_svg]:size-3.5">{ICON[s.layout]}</span>
            </li>
          ))}
        </ol>
      ) : slides.length ? <Row icon={running ? busy : <Check size={14} />}>Slide {slides.length} of {Math.max(of, slides.length)}</Row> : null}
    </div>
  );
}

function Points({ label, icon, items }: { label: string; icon: React.ReactNode; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-muted [&_svg]:size-3.5 [&_svg]:text-faint">{icon} {label}</h3>
      <ul className="space-y-1">
        {items.map((m) => (
          <li key={m} className="flex items-start gap-2.5">
            <span className="grid h-5 w-4 shrink-0 place-items-center"><span className="size-1.5 rounded-full bg-[var(--orange-9)]" /></span>
            <span className="min-w-0 wrap-anywhere">{m}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Result({ run: r, last, undone, noPrice, onTake, onUndo }: { run: Run; last: boolean; undone: boolean; noPrice: boolean; onTake?: () => void; onUndo: () => void }) {
  if (r.state === "failed") return <Failed error={r.error || "The proposal could not be written"} />;
  const missing = [...(noPrice && last && r.kind === "build" ? ["Services and price"] : []), ...r.missing];
  return (
    <div className="rise space-y-4">
      {r.state === "stopped" ? <Row icon={<StopSquare size={14} />}>Stopped</Row> : r.reply ? <p className="leading-relaxed wrap-anywhere">{r.reply}</p> : null}
      <Points label="Missing details" icon={<CircleAlert />} items={missing} />
      <Points label="Figures to verify" icon={<ListOrdered />} items={r.figures} />
      {r.after ? (
        last && onTake ? (
          <>
            <Row icon={<CircleAlert size={14} />}>Someone changed the slides while the AI was writing. Their version was kept.</Row>
            <Button variant="ghost" onClick={onTake}><Sparkles size={14} /> Use AI version</Button>
          </>
        ) : null
      ) : undone ? <Row icon={<Undo size={14} />}>Undone</Row> : last && (r.state === "done" || r.kind === "build") ? <Button variant="ghost" onClick={onUndo}><Undo size={14} /> Undo</Button> : null}
    </div>
  );
}

const IDEAS = ["Shorter text", "Warmer tone", "Monthly timeline"];
function Composer({ running, waiting, onSend, onStop, onBuild }: { running: boolean; waiting: boolean; onSend: (ask: string) => void; onStop: () => void; onBuild?: () => void }) {
  const [text, setText] = useState("");
  const [stopping, setStopping] = useState(false);
  const [was, setWas] = useState(running);
  if (was !== running) { setWas(running); setStopping(false); }
  const send = () => {
    const ask = text.trim();
    if (!ask || running || waiting) return;
    setText("");
    onSend(ask);
  };
  if (running)
    return (
      <div className="flex shrink-0 justify-center border-t border-line p-3">
        <Button variant="ghost" busy={stopping} onClick={() => { setStopping(true); onStop(); }}>{stopping ? "Stopping" : <><StopSquare size={14} /> Stop</>}</Button>
      </div>
    );
  return (
    <div className="shrink-0 space-y-2.5 border-t border-line px-(--gutter) py-3">
      <div className="flex flex-wrap gap-1.5">
        {onBuild ? <Chip icon={<Sparkles size={12} />} onClick={onBuild}>Complete proposal</Chip> : null}
        {IDEAS.map((i) => <Chip key={i} onClick={() => setText(i)}>{i}</Chip>)}
      </div>
      <div className="flex items-end gap-2 rounded-xl bg-panel p-2 shadow-input transition-shadow focus-within:shadow-focus">
        <textarea aria-label="Change request" placeholder="Change request" rows={1} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} className="field-sizing-content max-h-40 min-h-8 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1.5 leading-5 outline-none placeholder:text-faint max-md:text-[16px]" />
        <button type="button" aria-label="Send" disabled={!text.trim() || waiting} onClick={send} className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand text-white transition-[transform,opacity] duration-[var(--duration-fast)] active:scale-95 disabled:opacity-30"><ArrowUp size={16} /></button>
      </div>
    </div>
  );
}
const Chip = ({ icon, onClick, children }: { icon?: React.ReactNode; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} className="flex min-h-7 items-center gap-1.5 rounded-round px-2.5 text-[12px] text-muted shadow-card transition-colors duration-[var(--duration-fast)] hover:bg-hover hover:text-ink">{icon}{children}</button>
);

// The questions -------------------------------------------------------------------------------------------------------------

function Questions({ data, onDone }: { data: Data; onDone: (brief: Brief, lines: Line[] | null) => void }) {
  const { quote: q, services } = data;
  const [step, setStep] = useState(0);
  const [brief, setBrief] = useState<Brief>({});
  const named = (l: { name: string }, s: Service) => l.name.trim().toLowerCase() === s.name.trim().toLowerCase();
  const [picked, setPicked] = useState(() => new Set(services.filter((s) => q.lines.some((l) => named(l, s))).map((s) => s.id)));
  const file = useRef<HTMLInputElement>(null);
  const steps = ["goals", "notes", ...(services.length && !q.packages.length ? ["services"] : [])] as ("goals" | "notes" | "services")[];
  const now = steps[step]!;
  const end = () => {
    // Lines already on the quote keep their own price.
    const lines = [...q.lines.filter((l) => !services.some((s) => named(l, s) && !picked.has(s.id))), ...services.filter((s) => picked.has(s.id) && !q.lines.some((l) => named(l, s))).map((s) => serviceLine(s))];
    onDone(brief, JSON.stringify(lines) === JSON.stringify(q.lines) ? null : lines);
  };
  const next = () => (step < steps.length - 1 ? setStep(step + 1) : end());
  const keys = (e: React.KeyboardEvent) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); next(); } };
  async function read(f: File | undefined) {
    if (!f) return;
    if (f.size > 400_000) return notify("File too large");
    const text = (await f.text()).replace(/^WEBVTT.*$|^\d+$|^\d\d:\d\d.*-->.*$/gm, "").replace(/\n{2,}/g, "\n").trim();
    if (/\u0000/.test(text)) return notify("Text files only");
    setBrief((b) => ({ ...b, notes: [b.notes?.trim(), text].filter(Boolean).join("\n\n").slice(0, 40_000) }));
  }
  const area = "field-sizing-content block max-h-64 min-h-28 w-full resize-none overflow-y-auto bg-transparent leading-relaxed outline-none placeholder:text-faint max-md:text-[16px]";
  const Q = { goals: { icon: <Target size={15} />, title: "Client goals" }, notes: { icon: <StickyNote size={15} />, title: "Call notes" }, services: { icon: <Package size={15} />, title: "Services" } }[now];
  return (
    <section aria-label="Questions" className="rise rounded-xl bg-panel shadow-pop" onKeyDown={keys}>
      <div key={now} className="stage-in p-4">
        <h2 className="mb-3 flex items-center gap-2 font-medium [&_svg]:text-faint">{Q.icon} {Q.title}</h2>
        {now === "goals" ? (
          <textarea autoFocus aria-label="Client goals" placeholder="Current situation, priorities and expected results" maxLength={4000} value={brief.goals ?? ""} onChange={(e) => setBrief({ ...brief, goals: e.target.value })} className={area} />
        ) : now === "notes" ? (
          <textarea autoFocus aria-label="Call notes" placeholder="Notes, emails or a call transcript" maxLength={40_000} value={brief.notes ?? ""} onChange={(e) => setBrief({ ...brief, notes: e.target.value })} className={area} />
        ) : (
          <ul className="-mx-2 max-h-64 overflow-y-auto">
            {services.map((s) => (
              <li key={s.id}>
                <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover">
                  <Checkbox label={s.name} checked={picked.has(s.id)} onChange={(on) => setPicked((p) => { const n = new Set(p); if (on) n.add(s.id); else n.delete(s.id); return n; })} />
                  <span className="min-w-0 flex-1 wrap-anywhere">{s.name}</span>
                  <span className="text-muted tabular-nums">{s.rate ? ruleOf(s.rate, q.currency) : <>{formatMoney(s.price, q.currency)}{SHORT[s.every]}</>}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-line-light px-3 py-2.5">
        {now === "notes" ? (
          <>
            <input ref={file} type="file" accept=".txt,.md,.vtt,.srt,.csv,text/plain" aria-label="Notes file" className="hidden" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
            <IconButton label="Text file" onClick={() => file.current?.click()}><Paperclip size={15} /></IconButton>
          </>
        ) : null}
        <span className="flex items-center gap-1.5 pl-1" role="img" aria-label={`Question ${step + 1} of ${steps.length}`}>
          {steps.map((s, i) => <span key={s} className={`h-1.5 rounded-round transition-[width,background-color] duration-[var(--duration-normal)] ${i === step ? "w-4 bg-brand" : "w-1.5 bg-faint opacity-50"}`} />)}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          {step ? <Button variant="plain" onClick={() => setStep(step - 1)}>Back</Button> : null}
          {step < steps.length - 1 ? <Button variant="ghost" onClick={end}>Skip all</Button> : null}
          <Button onClick={next}>{step < steps.length - 1 ? "Next" : <><Sparkles size={14} /> Create</>}</Button>
        </span>
      </div>
    </section>
  );
}

// The slides ----------------------------------------------------------------------------------------------------------------

/** While a change arrives, a slide that reads the same so far isn't being changed: it stays whole. */
function unlessSame(s: Slide, was: Slide | undefined): Slide {
  if (!was || s.layout !== was.layout) return s;
  const starts = (a: string, b: string) => b.startsWith(a);
  const same = starts(s.heading, was.heading) && starts(s.text, was.text) && s.items.every((i, n) => { const o = was.items[n]; return o && starts(i.title, o.title) && starts(i.text, o.text) && starts(i.value, o.value); });
  return same ? was : s;
}

/** The template first. Each slide takes its place as it's written, and the page follows it. */
function Canvas({ slides, view, kind, look, deck, of, waiting }: { slides: Slide[]; view: Slide[] | null; kind: "build" | "change"; look: Look | null; deck: Deck; of: number; waiting: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const writing = view?.at(-1)?.id;
  const [was, setWas] = useState(Boolean(view));
  if (was !== Boolean(view)) { setWas(Boolean(view)); setHeld(false); }
  useEffect(() => {
    if (!writing || held) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.current?.querySelector(`[data-slide="${CSS.escape(writing)}"]`)?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  }, [writing, held]);
  // Once it's written, back to the first slide.
  const before = useRef(false);
  useEffect(() => {
    if (before.current && !view && !held) box.current?.scrollTo({ top: 0, behavior: "smooth" });
    before.current = Boolean(view);
  }, [view, held]);
  const now = view?.map((s) => (kind === "change" ? unlessSame(s, slides.find((o) => o.id === s.id)) : s)) ?? [];
  const taken = new Set(now.map((s) => s.id));
  const rest = slides.filter((s) => !taken.has(s.id));
  const shown = [...now, ...rest].filter((s) => s.id === writing || hasContent(s, deck.lines));
  const hold = () => { if (view) setHeld(true); };
  return (
    <div className="relative h-full">
      <div ref={box} onWheel={hold} onTouchMove={hold} className="h-full overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto w-full max-w-[820px]">
          <p className="label-mono mb-3 flex min-h-5 items-center gap-1.5">
            {view || waiting ? <><Loader size={3} className="" /> {view?.length ? `Slide ${view.length} of ${of}` : waiting ? "Writing in progress" : "Preparation"}</> : <><Eye size={14} /> Preview</>}
          </p>
          <Branded look={look}>
            <div className="space-y-4">
              {shown.map((s, i) => {
                const on = s.id === writing;
                const later = Boolean(view) && kind === "build" && !taken.has(s.id);
                return (
                  <div key={s.id} data-slide={s.id} data-writing={on || undefined} className={`rounded-2xl outline-offset-2 transition-opacity duration-500 ${on ? "outline-2 outline-brand" : ""} ${later || waiting ? "opacity-35" : ""}`}>
                    <SlideView s={s} d={deck} n={i + 1} of={shown.length} ghost={on && kind === "build"} />
                  </div>
                );
              })}
            </div>
          </Branded>
        </div>
      </div>
      {view && held ? (
        <div className="absolute inset-x-0 bottom-4 flex justify-center">
          <Button className="rise" onClick={() => setHeld(false)}><ChevronDown size={14} /> Follow</Button>
        </div>
      ) : null}
    </div>
  );
}
