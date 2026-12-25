// A proposal: slides in the agency's brand, shown on the quote's link before the price. One shape for every slide, so
// changing its layout keeps what was written. The database checks the same shape (slides_ok in db/012_contracts.sql).
// The set of layouts and the three styles follow Presenton's templates (Apache 2.0); the drawing in components/Slides.tsx is ours.

import { fillWords } from "./contracts/words.ts";
import { box, type Line } from "./quotes.ts";
import type { Profile } from "./setup.ts";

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
  return (["month", "once"] as const).flatMap((every) => {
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
  slides.map((s) => ({ ...s, heading: fillWords(s.heading, v), text: fillWords(s.text, v), items: s.items.map((i) => ({ ...i, title: fillWords(i.title, v), text: fillWords(i.text, v) })) }));

/** The rows a slide shows: what was written, or the quote's own services. */
export const rowsOf = (s: Slide, lines: Line[]): Item[] =>
  s.layout === "services" ? services(lines).slice(0, 9).map((l) => newItem({ title: l.name.trim(), text: l.description.trim(), value: l.optional ? "Optional" : "" })) : LAYOUT[s.layout].item ? s.items.filter(full) : [];

/** Whether there's anything on it besides a heading. An empty slide never reaches the client. */
export const hasContent = (s: Slide, lines: Line[]) => s.layout === "cover" || (s.layout === "pricing" && services(lines).length > 0) || Boolean((LAYOUT[s.layout].text && s.text.trim()) || (LAYOUT[s.layout].image && s.image) || rowsOf(s, lines).length);
export const shownSlides = (slides: Slide[], lines: Line[]) => slides.filter((s) => hasContent(s, lines));

type Plan = { name: string; goals: [string, string][]; steps: [string, string][]; phases: [string, string][] };
/** What an agency of each kind usually does, in words that promise nothing. Theirs to change. */
const PLANS: Record<NonNullable<Profile["focus"]>, Plan> = {
  seo: {
    name: "SEO proposal",
    goals: [["Visibility", "Stronger positions for the searches that matter"], ["Traffic", "More qualified visits from search"], ["Leads", "More calls, forms and bookings"]],
    steps: [["Audit", "Technical health, content and competitors"], ["Strategy", "Keyword map and priorities"], ["Delivery", "Technical fixes, content and links"], ["Reporting", "Results and next actions every month"]],
    phases: [["Foundation", "Audit, tracking and priorities"], ["Improvement", "Technical fixes and key pages"], ["Growth", "New content and links"]],
  },
  ads: {
    name: "Paid advertising proposal",
    goals: [["Reach", "The right audience on the right platforms"], ["Conversions", "More leads and sales from the same budget"], ["Efficiency", "A lower cost for every new customer"]],
    steps: [["Account audit", "Tracking, structure and wasted spend"], ["Campaign plan", "Audiences, offers and budgets"], ["Launch", "Ads, landing pages and tracking"], ["Optimization", "Tests and budget changes every week"]],
    phases: [["Setup", "Tracking, audiences and creative"], ["Testing", "Ads and offers compared"], ["Scaling", "Budget moved to the best performers"]],
  },
  social: {
    name: "Social media proposal",
    goals: [["Awareness", "A brand more people recognize"], ["Engagement", "Conversations with the right audience"], ["Demand", "More visits and enquiries from social"]],
    steps: [["Profile audit", "Channels, content and competitors"], ["Content plan", "Themes, formats and calendar"], ["Production", "Posts, stories and short videos"], ["Community", "Replies, reviews and reporting"]],
    phases: [["Foundation", "Audit, voice and calendar"], ["Consistency", "A steady publishing rhythm"], ["Growth", "More of the content that performs"]],
  },
  content: {
    name: "Content proposal",
    goals: [["Authority", "Content that shows real expertise"], ["Traffic", "Topics people already search for"], ["Leads", "Readers who become enquiries"]],
    steps: [["Research", "Audience, topics and competitors"], ["Content plan", "Formats, briefs and calendar"], ["Production", "Writing, editing and design"], ["Distribution", "Publishing, email and reporting"]],
    phases: [["Foundation", "Research, voice and calendar"], ["Publishing", "The first full content cycle"], ["Growth", "Updates and new formats"]],
  },
  web: {
    name: "Website proposal",
    goals: [["Clarity", "A clear offer on every page"], ["Speed", "Fast pages on every device"], ["Conversions", "More visitors who get in touch"]],
    steps: [["Discovery", "Goals, audience and content"], ["Design", "Structure, style and key pages"], ["Development", "Build, content and testing"], ["Launch", "Go-live, training and support"]],
    phases: [["Discovery and design", "Structure and page designs"], ["Development", "Build and content"], ["Launch", "Testing and go-live"]],
  },
  full: {
    name: "Marketing proposal",
    goals: [["Visibility", "A brand found in more places"], ["Demand", "More qualified enquiries"], ["Retention", "Customers who come back"]],
    steps: [["Audit", "Channels, website and competitors"], ["Strategy", "Priorities, channels and budget"], ["Delivery", "Campaigns, content and website"], ["Reporting", "Results and next actions every month"]],
    phases: [["Foundation", "Audit, tracking and priorities"], ["Launch", "The first campaigns and content"], ["Growth", "More of the work that performs"]],
  },
  other: {
    name: "Service proposal",
    goals: [["Clarity", "One plan with clear priorities"], ["Quality", "Work delivered to a high standard"], ["Results", "Progress measured every month"]],
    steps: [["Discovery", "Goals, needs and constraints"], ["Plan", "Priorities and schedule"], ["Delivery", "Work completed and reviewed"], ["Reporting", "Results and next actions"]],
    phases: [["Kickoff", "Goals and access"], ["Delivery", "The first results"], ["Refinement", "Improvements over time"]],
  },
};
const PERIODS = ["Month 1", "Months 2 to 3", "Month 4 onward"];
export const planName = (focus: Profile["focus"] = "seo") => PLANS[focus].name;

/** A proposal to start from, for the agency's specialty. What only the agency knows (results, testimonials, people) stays
 *  empty, and empty slides don't show. `about` is what the agency's website says it does. */
export function starter(about = "", focus: Profile["focus"] = "seo"): Slide[] {
  const plan = PLANS[focus];
  const rows = (all: [string, string][]) => all.map(([title, text]) => newItem({ title, text }));
  return [
    newSlide("cover"),
    newSlide("text", { heading: "Overview", text: "{{agency}} proposes this plan for {{client}}. It covers the goals, the services included, the approach, the timeline and the price." }),
    newSlide("cards", { heading: "Goals", items: rows(plan.goals) }),
    newSlide("services"),
    newSlide("steps", { heading: "Approach", items: rows(plan.steps) }),
    newSlide("timeline", { items: plan.phases.map(([title, text], i) => newItem({ title, text, value: PERIODS[i]! })) }),
    newSlide("numbers"),
    newSlide("quote"),
    newSlide("team"),
    ...(about.trim() ? [newSlide("text", { heading: "Agency profile", text: firstWords(about) })] : []),
    newSlide("pricing"),
    newSlide("steps", { heading: "Next steps", items: rows([["Signature", "Agreement signed online"], ["Payment", "Billing set up by card"], ["Kickoff", "Goals, access and first tasks"]]) }),
  ];
}
/** The first sentences, up to about 400 letters. */
export function firstWords(text: string, most = 400) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= most) return clean;
  const cut = clean.slice(0, most);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}
