"use client";

import { asList, type FieldConfig, type FieldType } from "@/lib/fieldTypes";
import { Star } from "./Icons";
import { Badge, type Tone } from "./ui";

// How the newer field types look: stars, colored choices, lists of emails, links and phones, and rich text.

export const CHOICE_COLORS: { value: Tone; label: string }[] = [
  { value: "gray", label: "Gray" },
  { value: "brand", label: "Blue" },
  { value: "green", label: "Green" },
  { value: "amber", label: "Amber" },
  { value: "red", label: "Red" },
  { value: "violet", label: "Violet" },
];
/** What a tag can wear: the choices above, and the ones a project's types have too. */
const TONES = new Set<unknown>([...CHOICE_COLORS.map((x) => x.value), "sky", "pink", "yellow", "turquoise", "brand"]);
const isTone = (c: unknown): c is Tone => TONES.has(c);

/** A choice as a square tag, in its color when one is set. */
export function ChoiceTag({ value, config }: { value: string; config?: FieldConfig | null }) {
  const c = config?.colors?.[value];
  return <Badge tone={isTone(c) ? c : "gray"}>{value}</Badge>;
}

/** 1 to max stars. With onChange, clicking a star sets it; clicking the current one clears it. */
export function Stars({ value, max = 5, onChange, label }: { value: number | null; max?: number; onChange?: (n: number | null) => void; label?: string }) {
  const n = Math.max(0, Math.min(max, Math.round(Number(value) || 0)));
  return (
    <span className="inline-flex items-center gap-0.5" role={onChange ? "radiogroup" : undefined} aria-label={label}>
      {Array.from({ length: max }, (_, i) => {
        const on = i < n;
        const star = <Star size={15} className={on ? "fill-current text-warning" : "fill-current text-line-strong"} />;
        return onChange ? (
          <button key={i} type="button" role="radio" aria-checked={i + 1 === n} aria-label={`${i + 1} of ${max}`} onClick={(e) => (e.stopPropagation(), onChange(i + 1 === n ? null : i + 1))} className="rounded-sm px-px hover:scale-110">
            {star}
          </button>
        ) : (
          <span key={i}>{star}</span>
        );
      })}
    </span>
  );
}

const href = (type: FieldType, v: string) =>
  type === "emails" ? `mailto:${v}` : type === "phones" ? `tel:${v.replace(/[^\d+]/g, "")}` : type === "links" ? (/^https?:/i.test(v) ? v : `https://${v}`) : null;

/** Several emails, links, phones or values: the first few as tags, links clickable. */
export function ListValues({ type, value, max = 3 }: { type: FieldType; value: unknown; max?: number }) {
  const items = asList(value);
  if (!items.length) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {items.slice(0, max).map((x) => {
        const h = href(type, x);
        const look = "inline-flex h-[20px] max-w-48 items-center rounded-sm border border-line bg-panel px-1.5 text-[12px]";
        return h ? (
          <a key={x} href={h} target={type === "links" ? "_blank" : undefined} rel="noreferrer" onClick={(e) => e.stopPropagation()} className={`${look} text-brand hover:underline`}>
            <span className="wrap-anywhere">{type === "links" ? x.replace(/^https?:\/\/(www\.)?/i, "") : x}</span>
          </a>
        ) : (
          <span key={x} className={look}>
            <span className="wrap-anywhere">{x}</span>
          </span>
        );
      })}
      {items.length > max ? <span className="text-[12px] text-faint">+{items.length - max}</span> : null}
    </span>
  );
}

/** Light markdown: paragraphs, "- " bullets, **bold** and _italic_. Nothing else is read as markup. */
export function RichText({ text }: { text: string }) {
  const inline = (s: string, k: string) =>
    s.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).map((part, i) =>
      /^\*\*[^*]+\*\*$/.test(part) ? <strong key={`${k}${i}`}>{part.slice(2, -2)}</strong> : /^_[^_]+_$/.test(part) ? <em key={`${k}${i}`}>{part.slice(1, -1)}</em> : part,
    );
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*[-*]\s+/.test(l)))
          return (
            <ul key={i} className="list-disc space-y-0.5 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*[-*]\s+/, ""), `${i}-${j}-`)}</li>
              ))}
            </ul>
          );
        return (
          <p key={i} className="whitespace-pre-wrap">
            {inline(b, `${i}-`)}
          </p>
        );
      })}
    </div>
  );
}
