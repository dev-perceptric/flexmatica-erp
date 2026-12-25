// The templates every agency can start from, in words that promise nothing. What only the agency knows (results, testimonials,
// people) stays empty: the AI fills it from what it's given, and empty slides don't show.

import { firstWords, newItem, newSlide, type Slide } from "./proposal.ts";
import type { Profile } from "./setup.ts";

export const STAGES = ["pitch", "proposal", "renewal"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE: Record<Stage, { label: string; tone: "sky" | "violet" | "green" }> = { pitch: { label: "Pitch", tone: "sky" }, proposal: { label: "Proposal", tone: "violet" }, renewal: { label: "Renewal", tone: "green" } };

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

export type Starter = { key: string; stage: Stage; name: string; about: string; guide: string; slides: () => Slide[] };
const NEXT: [string, string][] = [["Signature", "Agreement signed online"], ["Payment", "Billing set up by card"], ["Kickoff", "Goals, access and first tasks"]];
/** All of them, for the agency's specialty. */
export function starters(about = "", focus: Profile["focus"] = "seo"): Starter[] {
  const plan = PLANS[focus];
  const rows = (all: [string, string][]) => all.map(([title, text]) => newItem({ title, text }));
  const phases = () => plan.phases.map(([title, text], i) => newItem({ title, text, value: PERIODS[i]! }));
  return [
    {
      key: "introduction", stage: "pitch", name: "Introduction deck", about: "Agency, approach and proof for a first meeting",
      guide: "For a first meeting. Focus on the client's situation and why this agency fits. Do not discuss price.",
      slides: () => [newSlide("cover"), newSlide("text", { heading: "Current situation" }), newSlide("cards", { heading: "Opportunities", items: rows(plan.goals) }), newSlide("steps", { heading: "Approach", items: rows(plan.steps) }), newSlide("numbers", { heading: "Client results" }), newSlide("quote"), newSlide("team"), ...(about.trim() ? [newSlide("text", { heading: "Agency profile", text: firstWords(about) })] : []), newSlide("steps", { heading: "Next steps", items: rows([["Discovery call", "Goals, budget and timing"], ["Proposal", "Scope, schedule and price"], ["Kickoff", "Access and first tasks"]]) })],
    },
    {
      key: "audit", stage: "pitch", name: "Audit findings", about: "Findings, priorities and a plan after an audit",
      guide: "Presents an audit. Use only findings from the notes. Put the most valuable fix first and link every finding to a business effect.",
      slides: () => [newSlide("cover"), newSlide("text", { heading: "Summary" }), newSlide("cards", { heading: "Strengths" }), newSlide("cards", { heading: "Findings" }), newSlide("numbers", { heading: "Current figures" }), newSlide("steps", { heading: "Priorities" }), newSlide("timeline", { items: phases() }), newSlide("services", { heading: "Recommended services" }), newSlide("steps", { heading: "Next steps", items: rows(NEXT) })],
    },
    { key: "service", stage: "proposal", name: plan.name, about: "Goals, services, timeline and price", guide: "", slides: () => starter(about, focus) },
    {
      key: "short", stage: "proposal", name: "Short proposal", about: "Scope and price on five slides",
      guide: "For a small project or a client who already agreed in principle. Keep everything as short as possible.",
      slides: () => [newSlide("cover"), newSlide("text", { heading: "Overview", text: "{{agency}} proposes this plan for {{client}}. It covers the services included, the price and the next steps." }), newSlide("services"), newSlide("pricing"), newSlide("steps", { heading: "Next steps", items: rows(NEXT) })],
    },
    {
      key: "pricing", stage: "proposal", name: "Pricing proposal", about: "Value first, then services and price",
      guide: "The client already knows the agency and is comparing prices. Show what the work changes for the business before the price, and why this plan fits their situation.",
      slides: () => [newSlide("cover"), newSlide("text", { heading: "Goals" }), newSlide("cards", { heading: "Value", items: rows(plan.goals) }), newSlide("services"), newSlide("cards", { heading: "Reasons for this plan" }), newSlide("numbers"), newSlide("quote"), newSlide("pricing"), newSlide("steps", { heading: "Next steps", items: rows(NEXT) })],
    },
    {
      key: "renewal", stage: "renewal", name: "Renewal proposal", about: "Results so far and the plan for the next term",
      guide: "For a current client whose term is ending. Start with what was delivered and achieved, then the goals for the next term.",
      slides: () => [newSlide("cover"), newSlide("text", { heading: "Period in review" }), newSlide("numbers"), newSlide("chart"), newSlide("cards", { heading: "Completed work" }), newSlide("cards", { heading: "Goals for the next term" }), newSlide("services"), newSlide("timeline"), newSlide("pricing"), newSlide("steps", { heading: "Next steps", items: rows([["Signature", "New term signed online"], ["Planning", "Priorities for the first month"]]) })],
    },
    {
      key: "additional", stage: "renewal", name: "Additional services", about: "One more service for a current client",
      guide: "For a current client. Link the new service to results or requests from the notes, and explain how it works with what they already have.",
      slides: () => [newSlide("cover"), newSlide("text", { heading: "Opportunity" }), newSlide("services", { heading: "Additional services" }), newSlide("cards", { heading: "Benefits" }), newSlide("steps", { heading: "Approach", items: rows(plan.steps) }), newSlide("pricing"), newSlide("steps", { heading: "Next steps", items: rows([["Signature", "Agreement signed online"], ["Start", "Added to the current schedule"]]) })],
    },
  ];
}
