// A proposal: slides in the agency's brand, shown on the quote's link before the price. One shape for every slide, so
// changing its layout keeps what was written. The database checks the same shape (slides_ok in db/012_contracts.sql).
// The set of layouts follows Presenton's (Apache 2.0); the drawing in components/Slides.tsx is ours.

import type { Line } from "./quotes.ts";

export const LAYOUTS = ["cover", "text", "picture", "services", "cards", "steps", "timeline", "numbers", "quote", "team"] as const;
export type Layout = (typeof LAYOUTS)[number];
export type Item = { title: string; text: string; value: string; image: string };
export type Slide = { id: string; layout: Layout; heading: string; text: string; image: string; items: Item[] };

/** What each layout is called, starts as, and asks for. `item` names its rows, `most` how many fit on a slide. */
export const LAYOUT: Record<Layout, { label: string; heading: string; text?: string; image?: boolean; item?: { one: string; title: string; text?: string; value?: string; image?: boolean }; most?: number }> = {
  cover: { label: "Cover", heading: "", text: "Subtitle", image: true },
  text: { label: "Text", heading: "Overview", text: "Text" },
  picture: { label: "Text and picture", heading: "Opportunity", text: "Text", image: true },
  services: { label: "Services", heading: "Services", text: "Introduction" },
  cards: { label: "Cards", heading: "Goals", text: "Introduction", item: { one: "card", title: "Title", text: "Text" }, most: 6 },
  steps: { label: "Steps", heading: "Approach", text: "Introduction", item: { one: "step", title: "Title", text: "Text" }, most: 5 },
  timeline: { label: "Timeline", heading: "Timeline", text: "Introduction", item: { one: "milestone", title: "Title", text: "Text", value: "Period" }, most: 6 },
  numbers: { label: "Results", heading: "Results", text: "Introduction", item: { one: "result", title: "Description", value: "Number" }, most: 4 },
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

/** The rows a slide shows: what was written, or the quote's own services. */
export const rowsOf = (s: Slide, lines: Line[]): Item[] =>
  s.layout === "services" ? services(lines).slice(0, 9).map((l) => newItem({ title: l.name.trim(), text: l.description.trim(), value: l.optional ? "Optional" : "" })) : LAYOUT[s.layout].item ? s.items.filter(full) : [];

/** Whether there's anything on it besides a heading. An empty slide never reaches the client. */
export const hasContent = (s: Slide, lines: Line[]) => s.layout === "cover" || Boolean((LAYOUT[s.layout].text && s.text.trim()) || (LAYOUT[s.layout].image && s.image) || rowsOf(s, lines).length);
export const shownSlides = (slides: Slide[], lines: Line[]) => slides.filter((s) => hasContent(s, lines));

/** A proposal to start from: the usual path of an SEO proposal. What only the agency knows stays empty, and empty slides
 *  don't show. `about` is what the agency's website says it does. */
export const starter = (about = ""): Slide[] => [
  newSlide("cover"),
  newSlide("text", { heading: "Overview" }),
  newSlide("cards", { heading: "Goals", items: [newItem({ title: "Visibility" }), newItem({ title: "Traffic" }), newItem({ title: "Leads" })] }),
  newSlide("services"),
  newSlide("steps", { heading: "Approach", items: [newItem({ title: "Audit" }), newItem({ title: "Strategy" }), newItem({ title: "Delivery" }), newItem({ title: "Reporting" })] }),
  newSlide("timeline"),
  newSlide("numbers"),
  newSlide("quote"),
  newSlide("team"),
  ...(about.trim() ? [newSlide("text", { heading: "Agency profile", text: firstWords(about) })] : []),
];
/** The first sentences, up to about 400 letters. */
export function firstWords(text: string, most = 400) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= most) return clean;
  const cut = clean.slice(0, most);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}
