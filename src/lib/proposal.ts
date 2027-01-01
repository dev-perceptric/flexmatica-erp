// A proposal: slides in the agency's brand, shown on the quote's link before the price. One shape for every slide, so
// changing its layout keeps what was written. The database checks the same shape (slides_ok in db/012_contracts.sql).
// The set of layouts and the three styles follow Presenton's templates (Apache 2.0); the drawing in components/Slides.tsx is ours.

import { fillWords } from "./contracts/words.ts";
import { box, type Line, EVERIES } from "./quotes.ts";

export const LAYOUTS = ["cover", "text", "picture", "services", "pricing", "cards", "steps", "timeline", "numbers", "chart", "quote", "team"] as const;
export type Layout = (typeof LAYOUTS)[number];
export type Item = { title: string; text: string; value: string; image: string };
export type Slide = { id: string; layout: Layout; heading: string; text: string; image: string; items: Item[] };

/** What each layout is called, starts as, and asks for. `item` names its rows, `most` how many fit on a slide. */
export const LAYOUT: Record<Layout, { label: string; heading: string; text?: string; image?: boolean; item?: { one: string; title: string; text?: string; value?: string; image?: boolean }; most?: number }> = {
  cover: { label: "Cover", heading: "", text: "Subtitle", image: true },
  text: { label: "Text", heading: "Overview", text: "Text" },
  picture: { label: "Text and picture", heading: "Opportunity", text: "Text", image: true },
  services: { label: "Services", heading: "Services", text: "Introduction" },
  pricing: { label: "Pricing", heading: "Pricing", text: "Introduction" },
  cards: { label: "Cards", heading: "Goals", text: "Introduction", item: { one: "card", title: "Title", text: "Text" }, most: 6 },
  steps: { label: "Steps", heading: "Approach", text: "Introduction", item: { one: "step", title: "Title", text: "Text" }, most: 5 },
  timeline: { label: "Timeline", heading: "Timeline", text: "Introduction", item: { one: "milestone", title: "Title", text: "Text", value: "Period" }, most: 6 },
  numbers: { label: "Results", heading: "Results", text: "Introduction", item: { one: "result", title: "Description", value: "Number" }, most: 4 },
  chart: { label: "Chart", heading: "Growth", text: "Introduction", item: { one: "column", title: "Label", value: "Number" }, most: 8 },
  quote: { label: "Testimonial", heading: "", text: "Testimonial", image: true, item: { one: "person", title: "Name", text: "Role and company" }, most: 1 },
  team: { label: "Team", heading: "Team", text: "Introduction", item: { one: "person", title: "Name", text: "Role", image: true }, most: 6 },
};
export const MOST_SLIDES = 30;

const newId = () => crypto.randomUUID().slice(0, 8);
export const newItem = (from: Partial<Item> = {}): Item => ({ title: "", text: "", value: "", image: "", ...from });
export const newSlide = (layout: Layout, from: Partial<Slide> = {}): Slide => ({ id: newId(), layout, heading: LAYOUT[layout].heading, text: "", image: "", items: LAYOUT[layout].item ? Array.from({ length: layout === "quote" ? 1 : 3 }, () => newItem()) : [], ...from });
/** The same slides with ids of their own. */
export const copySlides = (slides: Slide[]) => slides.map((s) => ({ ...s, id: newId() }));

const full = (i: Item) => Boolean(i.title.trim() || i.text.trim() || i.value.trim() || i.image);
const services = (lines: Line[]) => lines.filter((l) => l.name.trim());

/** What the quote comes to, for the slide with its prices. Extras nobody has added yet aren't in the totals. */
export function pricesOf(lines: Line[], taxBp: number) {
  return EVERIES.flatMap((every) => {
    const mine = services(lines).filter((l) => l.every === every).sort((a, b) => Number(a.optional) - Number(b.optional));
    return mine.length ? [{ every, lines: mine, ...box(mine, every, taxBp) }] : [];
  });
}
/** The number in "+1,250 leads" or "3.1x", to draw a column as tall. Null when there is none. */
export function amountOf(value: string) {
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(value.replace(/(\d)[\s\u00a0](?=\d{3}\b)/g, "$1"));
  const n = m ? Number(m[0].replace(/,/g, "")) : NaN;
  return Number.isFinite(n) ? n : null;
}
/** Slides with {{client}} and {{agency}} filled in. */
export const filledSlides = (slides: Slide[], v: { client: string; agency: string }): Slide[] =>
  slides.map((s) => ({ ...s, heading: fillWords(s.heading, v), text: fillWords(s.text, v), items: s.items.map((i) => ({ ...i, title: fillWords(i.title, v), text: fillWords(i.text, v), value: fillWords(i.value, v) })) }));
/** A {{field}} that would reach the client as it is, and where it stands. Null when every one is filled. */
export function unfilled(q: { title: string; intro: string; changes?: string; lines: Line[]; packages: { name: string; text: string }[]; plan?: { name: string }[]; proposal: Slide[] }): string | null {
  const raw = (...texts: string[]) => /\{\{[^{}]*\}\}/.exec(texts.join(" "))?.[0];
  // The title, the introduction and the slides take the two names.
  const left = (...texts: string[]) => raw(fillWords(texts.join(" "), { client: "", agency: "" }));
  const said = left(q.title, q.intro) ?? raw(q.changes ?? "", ...(q.plan ?? []).map((p) => p.name), ...q.lines.flatMap((l) => [l.name, l.description]), ...q.packages.flatMap((k) => [k.name, k.text]));
  if (said) return `Unknown field ${said} in the quote`;
  const at = q.proposal.findIndex((s) => left(s.heading, s.text, ...s.items.flatMap((i) => [i.title, i.text, i.value])));
  if (at < 0) return null;
  const s = q.proposal[at]!;
  return `Unknown field ${left(s.heading, s.text, ...s.items.flatMap((i) => [i.title, i.text, i.value]))} on slide ${at + 1}, ${LAYOUT[s.layout].label.toLowerCase()}`;
}

/** A service in several packages is listed once. */
const once = (lines: Line[]) => lines.filter((l, i) => !l.package || lines.findIndex((x) => x.name.trim().toLowerCase() === l.name.trim().toLowerCase()) === i);
/** The rows a slide shows: what was written, or the quote's own services. */
export const rowsOf = (s: Slide, lines: Line[]): Item[] => {
  if (s.layout !== "services") return LAYOUT[s.layout].item ? s.items.filter(full) : [];
  const all = once(services(lines)).map((l) => newItem({ title: l.name.trim(), text: l.description.trim(), value: l.optional && !l.package ? "Optional" : "" }));
  // Nine fit. More than that are counted, so the slide never looks like the whole list when it isn't.
  return all.length > 9 ? [...all.slice(0, 8), newItem({ title: `+${all.length - 8} more`, text: "All services are listed with the prices." })] : all;
};

/** Whether there's anything on it besides a heading. An empty slide never reaches the client. */
export const hasContent = (s: Slide, lines: Line[]) => s.layout === "cover" || (s.layout === "pricing" && services(lines).length > 0) || Boolean((LAYOUT[s.layout].text && s.text.trim()) || (LAYOUT[s.layout].image && s.image) || rowsOf(s, lines).length);
export const shownSlides = (slides: Slide[], lines: Line[]) => slides.filter((s) => hasContent(s, lines));

/** The first sentences, up to about 400 letters. */
export function firstWords(text: string, most = 400) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= most) return clean;
  const cut = clean.slice(0, most);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}
