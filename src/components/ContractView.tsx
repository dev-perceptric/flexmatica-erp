"use client";

import { PdfPages } from "./PdfPages";
import { AgencyMark } from "./QuotePaper";
import { KINDS, shownIn, type Placed, type Sent } from "@/lib/contracts/place";

export type Me = { name: string; mark: string | null; initials: string | null };
export const NOBODY: Me = { name: "", mark: null, initials: null };

/** A contract with everything known in its place. Fields still open show what goes there. */
export function ContractView({ c, terms, me, signed = false, load, agency, logo }: { c: Sent; terms: string; me: Me; signed?: boolean; load: () => Promise<string | null>; agency: string; logo: string | null }) {
  if (c.file && c.pages)
    return (
      <section aria-label={c.name}>
        <PdfPages id={c.file} load={load} sizes={c.pages} overlay={(page, scale) => (c.fields ?? []).filter((f) => f.page === page).map((f) => <Spot key={f.id} f={f} scale={scale} value={shownIn(f, c, me, signed)} done={signed} />)} />
      </section>
    );
  return (
    <article aria-label={c.name} className="rounded-2xl bg-panel p-5 shadow-card sm:p-10">
      <AgencyMark name={agency} logo={logo} />
      <h2 className="brand-head mt-8 text-[22px] leading-tight font-semibold wrap-anywhere">{c.name}</h2>
      <p className="mt-4 text-[14px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-body">{terms.trim() || <span className="text-faint">Contract text</span>}</p>
      <div className="mt-10 grid gap-8 sm:grid-cols-2">
        <Block who={agency} name={c.signer?.name} title={c.signer?.title} mark={c.signer?.mark} />
        <Block who={c.values.client ?? "Client"} name={me.name || c.values.signatory} mark={me.mark ?? undefined} />
      </div>
    </article>
  );
}

const Block = ({ who, name, title, mark }: { who: string; name?: string; title?: string; mark?: string }) => (
  <div>
    <p className="font-medium wrap-anywhere">{who}</p>
    <div className="mt-2 flex h-14 items-end border-b border-line-strong pb-1">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {mark ? <img src={mark} alt={`Signature of ${name ?? who}`} className="max-h-12 max-w-full" /> : null}
    </div>
    <p className="mt-1.5 text-muted wrap-anywhere">{[name, title].filter(Boolean).join(", ") || "Signature"}</p>
  </div>
);

function Spot({ f, scale, value, done }: { f: Placed; scale: number; value: string; done: boolean }) {
  const box = { left: f.x * scale, top: f.y * scale, width: f.w * scale, height: f.h * scale };
  if (!value)
    return done ? null : (
      <span className="absolute flex items-center overflow-hidden rounded-[2px] px-1 leading-none" style={{ ...box, background: "color-mix(in srgb, var(--b-primary, #3b82f6) 12%, transparent)", color: "var(--b-text, #1d4ed8)", fontSize: Math.min(10 * scale, box.height * 0.6) }}>
        {f.kind === "checkbox" ? "" : f.label || KINDS[f.kind].label}
      </span>
    );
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
