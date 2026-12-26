// A written contract is plain text with three marks: "## " starts a section, "- " a list line, and **words** are bold.
// The page and the PDF read it the same way. It only changes how the words look, never the words themselves: sections
// get a number when none of them has its own. No imports, so tests load it directly.

export type Span = { text: string; bold: boolean };
export type Block = { kind: "heading" | "para" | "item"; spans: Span[] };

/** A line like "2. Fees" or "4.1 Term" standing alone reads as a title, as in most contracts that are pasted in. */
const NUMBERED = /^(?:(?:section|article|clause)\s+)?\d+(?:\.\d+)*[.):]?\s+\S/i;
const titled = (line: string, before: string | undefined, after: string | undefined) =>
  NUMBERED.test(line) && line.length <= 80 && !/[.;,:]$/.test(line) && !before?.trim() && Boolean(after?.trim()) && !NUMBERED.test(after!.trim());

export function spansOf(text: string): Span[] {
  return text.split(/\*\*(?=\S)(.+?)(?<=\S)\*\*/).map((t, i) => ({ text: t, bold: i % 2 === 1 })).filter((s) => s.text);
}
const plain = (spans: Span[]) => spans.map((s) => s.text).join("");

export function readContract(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  const add = (kind: Block["kind"], t: string) => out.push({ kind, spans: spansOf(t) });
  let para: string[] = [];
  const close = () => {
    if (para.length) add("para", para.join("\n"));
    para = [];
  };
  lines.forEach((raw, i) => {
    const line = raw.trim();
    const head = /^#{1,4}\s+(.+)$/.exec(line)?.[1];
    const item = /^[-*•]\s+(.+)$/.exec(line)?.[1];
    if (head || titled(line, lines[i - 1], lines[i + 1])) {
      close();
      add("heading", head ?? line);
    } else if (item) {
      close();
      add("item", item);
    } else if (!line) close();
    else if (!/^#{1,4}$/.test(line)) para.push(raw.trimEnd());
  });
  close();
  const heads = out.filter((b) => b.kind === "heading");
  if (heads.length > 1 && !heads.some((b) => /^((section|article|clause)\s+)?\d/i.test(plain(b.spans)))) heads.forEach((b, i) => (b.spans = [{ text: `${i + 1}. `, bold: false }, ...b.spans]));
  return out;
}

/** The first section that has a title and nothing under it, or null. */
export function emptySection(text: string): string | null {
  const all = readContract(text);
  const i = all.findIndex((b, k) => b.kind === "heading" && (all[k + 1]?.kind ?? "heading") === "heading");
  return i < 0 ? null : plain(all[i]!.spans);
}

/** Section names to start from. Only names: the words of a contract come from the agency and its lawyer. */
export const SECTIONS = ["Services", "Fees and payment", "Term and termination", "Client responsibilities", "Confidentiality", "Intellectual property", "Limitation of liability", "Governing law"];

const EMPTY_SUM = /^\D*0+(?:[.,]0+)?\D*$/;
/** What the quote settles, for the top of a written contract. A sum of nothing is left out. */
export function keyTerms(v: { number?: string; monthly?: string; quarterly?: string; yearly?: string; once?: string; schedule?: string; start?: string; term?: string }): { key: "number" | "monthly" | "quarterly" | "yearly" | "once" | "schedule" | "start" | "term"; label: string; value: string }[] {
  const sum = (s?: string) => (s && !EMPTY_SUM.test(s) ? s : "");
  const repeats = Boolean(sum(v.monthly) || sum(v.quarterly) || sum(v.yearly));
  const all = [
    { key: "number", label: "Quote", value: v.number ?? "" },
    { key: "monthly", label: "Monthly total", value: sum(v.monthly) },
    { key: "quarterly", label: "Quarterly total", value: sum(v.quarterly) },
    { key: "yearly", label: "Yearly total", value: sum(v.yearly) },
    { key: "once", label: "One-time total", value: sum(v.once) },
    { key: "start", label: "Billing start", value: repeats ? (v.start ?? "") : "" },
    { key: "term", label: "Minimum term", value: repeats ? (v.term ?? "") : "" },
    // Only when there's more than one payment. It can be long, so it's the last one.
    { key: "schedule", label: "Payment schedule", value: v.schedule && v.schedule !== "None" && !v.schedule.endsWith(" at signing") ? v.schedule : "" },
  ] as const;
  return all.filter((t) => t.value);
}
