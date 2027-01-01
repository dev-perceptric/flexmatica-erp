"use client";

import { CalendarCheck, Dollar, FileIcon, Hourglass, ListOrdered, Pencil, Repeat, CalendarDays, CalendarSync } from "./Icons";
import { useStyle } from "./LookStyle";
import { PdfPages } from "./PdfPages";
import { AgencyMark } from "./QuotePaper";
import { keyTerms, readContract, type Block, type Span } from "@/lib/contracts/doc";
import { KINDS, PALETTE, longDay, shownIn, typed, type Mark, type Placed, type Second, type Sent, type Side } from "@/lib/contracts/place";

export const NOBODY: Mark = { name: "", mark: null, initials: null };
/** Where a click on an open field leads: a field's id, the client's name or their signature. */
export type Ask = (what: string) => void;

const TERM_ICON = { number: <FileIcon />, monthly: <Repeat />, quarterly: <CalendarDays />, yearly: <CalendarSync />, once: <Dollar />, schedule: <ListOrdered />, start: <CalendarCheck />, term: <Hourglass /> };

/** A contract with everything known in its place. Fields still open show what goes there, and lead to where it's filled in
 *  when there is an `onAsk`. `side` is whose turn it is; the first person is done by the second's. `second` is only there when
 *  two people sign. */
export function ContractView({ c, terms, me, second, side = "client", signed = false, draft = false, load, agency, logo, onAsk }: { c: Sent; terms: string; me: Mark; second?: Second | null; side?: Side; signed?: boolean; /** Still being written, by the agency. */ draft?: boolean; load: () => Promise<string | null>; agency: string; logo: string | null; onAsk?: Ask }) {
  const style = useStyle();
  if (c.file && c.pages)
    return (
      <section aria-label={c.name}>
        <PdfPages id={c.file} load={load} sizes={c.pages} overlay={(page, scale) => (c.fields ?? []).filter((f) => f.page === page).map((f) => <Spot key={f.id} f={f} scale={scale} value={shownIn(f, c, me, signed, second)} done={signed || (side === "second" && f.who === "client")} side={side} onAsk={onAsk} />)} />
      </section>
    );
  const blocks = readContract(terms);
  const facts = keyTerms(c.values);
  const pad = "px-5 @min-[560px]:px-12";
  return (
    <div className="@container">
      <article aria-label={c.name} data-style={style === "bold" ? "modern" : style} className="sheet overflow-clip rounded-2xl shadow-card">
        <header data-style={style} className={`sheet ${pad} pt-6 pb-7 @min-[560px]:pt-10 @min-[560px]:pb-9 ${style === "editorial" ? "@min-[560px]:!pb-6" : ""}`}>
          {style === "modern" ? <span aria-hidden className="absolute inset-x-0 top-0 h-1.5" style={{ background: "var(--s-fill)" }} /> : null}
          <AgencyMark name={agency} logo={logo} dark={style === "bold"} />
          <h2 className="s-h mt-7 @min-[560px]:mt-10">{c.name}</h2>
          <dl className="mt-5 grid gap-x-8 gap-y-3 @min-[560px]:grid-cols-2">
            {[["Agency", c.values.agency ?? agency], ["Client", c.values.client]].map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="s-tiny !text-[12px]">{k}</dt>
                <dd className="s-title wrap-anywhere">{v}</dd>
              </div>
            ))}
          </dl>
        </header>
        {facts.length ? (
          <dl aria-label="Key terms" className={`${pad} grid grid-cols-2 gap-x-6 gap-y-4 py-5 @min-[560px]:grid-cols-[repeat(var(--n),auto)] @min-[560px]:gap-x-4`} style={{ "--n": facts.filter((t) => t.key !== "schedule").length, background: "var(--s-card)", borderBlock: "1px solid var(--s-line)" } as React.CSSProperties}>
            {facts.map((t) => (
              <div key={t.key} className={t.key === "schedule" ? "col-span-full" : "min-w-0"}>
                <dt className="s-tiny flex items-center gap-1.5 !text-[12px] [&_svg]:size-3.5">{TERM_ICON[t.key]} {t.label}</dt>
                <dd className="mt-0.5 font-semibold tabular-nums wrap-anywhere">{t.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <div className={`${pad} py-7 text-[14px] leading-relaxed @min-[560px]:py-9`}>
          {blocks.length ? <Words blocks={blocks} /> : <p className="opacity-40">Contract text</p>}
        </div>
        <footer aria-label="Signatures" className={`${pad} grid gap-4 pb-7 @min-[560px]:grid-cols-2 @min-[560px]:pb-12`}>
          {/* Sent without one, there's nobody left who could sign here. */}
          {c.signer?.mark || draft ? <Party role="Agency" who={c.values.agency ?? agency} name={c.signer?.name} title={c.signer?.title} mark={c.signer?.mark} on={c.signer?.mark && c.signer.on ? longDay(c.signer.on) : ""} /> : null}
          <Party role="Client" who={c.values.client ?? "Client"} name={me.name || c.values.signatory} mark={me.mark ?? undefined} on={me.mark || signed ? c.values.date : ""} onAsk={signed || side !== "client" ? undefined : onAsk} />
          {second ? <Party role={PALETTE.second.label} who={c.values.client ?? "Client"} name={second.name || second.person || undefined} mark={second.mark ?? undefined} on={second.on ? longDay(second.on) : ""} onAsk={signed || side !== "second" ? undefined : onAsk} /> : null}
        </footer>
      </article>
    </div>
  );
}

const Spans = ({ of }: { of: Span[] }) => of.map((s, i) => (s.bold ? <strong key={i} className="font-semibold">{s.text}</strong> : <span key={i}>{s.text}</span>));

/** Titles, paragraphs and lists. Lines that belong to one list stay one list. */
function Words({ blocks }: { blocks: Block[] }) {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.kind === "heading") out.push(<h3 key={i} dir="auto" className="contract-title mt-7 first:mt-0"><Spans of={b.spans} /></h3>);
    else if (b.kind === "para") out.push(<p key={i} dir="auto" className="s-text mt-2.5 first:mt-0"><Spans of={b.spans} /></p>);
    else {
      const items: Block[] = [];
      const at = i;
      while (blocks[i]?.kind === "item") items.push(blocks[i++]!);
      i--;
      out.push(
        <ul key={at} className="mt-2.5 list-disc space-y-1 pl-5 first:mt-0 marker:text-[var(--s-mark)]">
          {items.map((x, k) => <li key={k} dir="auto" className="s-text pl-1"><Spans of={x.spans} /></li>)}
        </ul>,
      );
    }
  }
  return out;
}

function Party({ role, who, name, title, mark, on, onAsk }: { role: string; who: string; name?: string; title?: string; mark?: string; on?: string; onAsk?: Ask }) {
  const open = onAsk && !mark;
  return (
    <section aria-label={`${role} signature`} className="min-w-0 p-4 @min-[560px]:p-5" style={{ border: "1px solid var(--s-line)", borderRadius: "min(var(--s-round), 14px)" }}>
      <p className="s-tiny !text-[12px]">{role}</p>
      <p className="s-title wrap-anywhere">{who}</p>
      <div className="mt-3 flex h-16 items-end border-b pb-1.5" style={{ borderColor: "var(--s-ink)" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {mark ? <img src={mark} alt={`Signature of ${name ?? who}`} className="max-h-13 max-w-full" /> : null}
        {open ? (
          <button type="button" onClick={() => onAsk("signature")} className="spot flex h-full w-full items-center justify-center gap-1.5 rounded-md text-[13px] font-medium">
            <Pencil size={14} /> Signature
          </button>
        ) : null}
      </div>
      <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13px]">
        {[["Name", name], ["Title", title], ["Date", on]].filter(([k, v]) => v || k !== "Title").map(([k, v]) => (
          <div key={k} className="contents">
            <dt style={{ color: "var(--s-muted)" }}>{k}</dt>
            <dd className="wrap-anywhere">{v || <span aria-hidden>&nbsp;</span>}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Spot({ f, scale, value, done, side, onAsk }: { f: Placed; scale: number; value: string; done: boolean; side: Side; onAsk?: Ask }) {
  const box = { left: f.x * scale, top: f.y * scale, width: f.w * scale, height: f.h * scale };
  // A field that's filled in can be clicked too, to change it.
  const mine = onAsk && !done && f.who === side && f.kind !== "date" && f.kind !== "company";
  const ask = () => onAsk?.(typed(f) ? f.id : f.kind === "name" ? "name" : "signature");
  if (!value) {
    if (done) return null;
    const words = f.kind === "checkbox" ? "" : f.label || KINDS[f.kind].label;
    const look = "spot absolute flex items-center overflow-hidden rounded-[2px] px-1 leading-none";
    const at = { ...box, fontSize: Math.min(10 * scale, box.height * 0.6) };
    return mine ? <button type="button" aria-label={f.label || KINDS[f.kind].label} data-open={f.required || undefined} onClick={ask} className={look} style={at}>{words}</button> : <span className={look} style={at}>{words}</span>;
  }
  if (value.startsWith("data:"))
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={value} alt={KINDS[f.kind].label} className="absolute object-contain object-left-bottom" style={box} />;
  if (f.kind === "checkbox")
    return (
      <svg aria-label="Checked" viewBox="0 0 10 10" className="absolute" style={box} fill="none" stroke="#1a1a1a" strokeWidth={1.2}>
        <path d="M2 5l2.2 2.5L8.2 2.2" />
      </svg>
    );
  return (
    <span className="absolute flex items-center leading-[1.15] wrap-anywhere text-[#1a1a1a]" style={{ ...box, padding: `0 ${2 * scale}px`, fontFamily: '"Inter Variable", Inter, sans-serif', fontSize: fitSize(value, f) * scale }}>
      {value}
    </span>
  );
}
/** About the size the PDF gives it: 11 points, smaller when the words are longer than their box. */
const fitSize = (text: string, f: Placed) => Math.max(5, Math.min(11, f.h * 0.75, (f.w - 4) / (text.length * 0.54)));
