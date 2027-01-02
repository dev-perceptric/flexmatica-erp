// The forms an agency starts from. Every use of one is a fresh copy.
import { copyForm, newField, newForm, type Field, type FieldType, type Form, type Step } from "./schema.ts";

export type Template = { id: string; name: string; kind: "lead" | "client"; about: string; form: () => Form };

type More = Partial<Omit<Field, "options" | "show">> & { options?: string[]; when?: [question: string, op: "is" | "is_not" | "filled", ...values: string[]] };
type Draft = { type: FieldType; label: string; more: More };
const q = (type: FieldType) => (label: string, more: More = {}): Draft => ({ type, label, more });
const text = q("text"), long = q("textarea"), email = q("email"), phone = q("phone"), site = q("url"), date = q("date"), tick = q("checkbox"), files = q("file"), scale = q("rating"), note = q("paragraph");
const pick = (type: "choice" | "multi" | "dropdown") => (label: string, options: string[], more: More = {}): Draft => ({ type, label, more: { ...more, options } });
const one = pick("choice"), many = pick("multi"), drop = pick("dropdown");
const need = { required: true };
const half = { half: true };

/** Pages of questions as written below, with ids, and conditions pointed at the question they name. */
function build(pages: [title: string, ...Draft[]][], more: Partial<Form>): Form {
  const seen = new Map<string, Field>();
  const steps: Step[] = pages.map(([title, ...drafts], i) => ({
    id: `p${i + 1}`,
    title,
    jumps: [],
    fields: drafts.map(({ type, label, more: { options = [], when, ...rest } }, n) => {
      const f = newField(type, { label, ...rest, id: `q${i + 1}_${n + 1}`, options: options.map((o, k) => ({ id: `o${i + 1}_${n + 1}_${k + 1}`, label: o })) });
      if (when) {
        const [name, op, ...values] = when;
        const from = seen.get(name)!;
        f.show = { field: from.id, op, values: values.map((v) => (v === "Other" && from.other ? "other" : from.options.find((o) => o.label === v)!.id)) };
      }
      seen.set(label, f);
      return f;
    }),
  }));
  return copyForm(newForm({ steps, ...more }));
}
const end = (title: string, words: string, more: Partial<Form["after"]> = {}) => ({ after: { kind: "message" as const, title, text: words, url: "", meeting: "", ...more } });

const BUDGET = ["Under $1,000", "$1,000 to $2,500", "$2,500 to $5,000", "$5,000 to $10,000", "Over $10,000"];
const SERVICES = ["Paid ads", "Social media", "Content", "SEO", "Web design", "Branding"];
const who = (more: Draft[] = []): Draft[] => [text("Full name", { ...need, ...half, save: "name", placeholder: "Alex Morgan" }), email("Work email", { ...need, ...half, save: "email", placeholder: "alex@company.com" }), ...more];
const company = text("Company", { ...half, save: "company" });
const number = phone("Phone number", { ...half, save: "phone" });
const website = site("Website", { ...need, save: "website", placeholder: "company.com" });

export const LEAD: Template = {
  id: "lead", name: "Lead form", kind: "lead", about: "Name, website, services and budget of a new lead",
  form: () => build([["", ...who([company, number]), website, many("Services of interest", SERVICES, { ...need, other: true }), drop("Monthly budget", BUDGET, need), long("Project details", { placeholder: "Current situation, goals and timing" })]], { title: "Project inquiry", intro: "Share a few details about your business. We reply within one business day.", button: "Send inquiry", ...end("Inquiry received", "Thank you. We will reply within one business day.") }),
};

export const QUESTIONNAIRE: Template = {
  id: "questionnaire", name: "Client questionnaire", kind: "client", about: "Goals, competitors, locations, access and past reports of a new client",
  form: () => build([
    ["Goals", many("Goals for the next six months", ["More leads", "More sales", "More brand awareness", "More website traffic", "Entry into a new market"], { ...need, other: true }), long("Priority products or services", { ...need, help: "The ones that earn the most, or that you want to grow first" }), text("Main measure of success", { placeholder: "Example: 40 qualified leads per month" })],
    ["Market", one("Service area", ["Local", "National", "International"], need), long("Target locations", { ...need, when: ["Service area", "is", "Local", "International"], placeholder: "One location per line" }), long("Main competitors", { ...need, placeholder: "One website per line" }), long("Ideal client")],
    ["Website and access", site("Website", { ...need, placeholder: "company.com" }), drop("Website platform", ["WordPress", "Shopify", "Webflow", "Wix", "Squarespace", "Custom"], { other: true }), many("Tools in use", ["Google Analytics", "Google Search Console", "Google Business Profile", "Google Ads", "CRM"], { other: true }),
      one("Access method", ["User invitations", "Password manager", "Kickoff call"], { ...need, when: ["Tools in use", "filled"] }), note("Please do not include passwords in this form.")],
    ["Past work", one("Previous marketing work", ["Agency", "Internal team", "Freelancer", "None"], need), long("Results of previous work", { when: ["Previous marketing work", "is_not", "None"], help: "What worked, and what did not" }), files("Past reports", { when: ["Previous marketing work", "is_not", "None"], help: "PDF, Word, Excel or images" }), long("Other information")],
  ], { title: "Client questionnaire", intro: "Your answers shape the first 90 days of work. Progress is saved automatically.", button: "Submit answers", ...end("Answers received", "Thank you. We will review your answers and contact you about the next steps.") }),
};

export const TEMPLATES: Template[] = [
  LEAD,
  QUESTIONNAIRE,
  {
    id: "audit", name: "SEO audit request", kind: "lead", about: "Website, keywords and competitors for an audit",
    form: () => build([["", website, text("Priority keywords", { placeholder: "Example: family lawyer austin" }), long("Main competitors", { placeholder: "One website per line" }), ...who()]], { title: "SEO audit request", intro: "We review your website and send the findings by email.", button: "Request audit", ...end("Audit request received", "We will email your audit within three business days.") }),
  },
  {
    id: "retainer", name: "Retainer inquiry", kind: "lead", about: "Services, budget, team and start date",
    form: () => build([
      ["Scope", many("Services required", SERVICES, { ...need, other: true }), drop("Monthly budget", BUDGET, need), one("Commitment", ["Month to month", "6 months", "12 months"], need)],
      ["Team and priorities", many("Internal roles", ["Marketing lead", "Writer", "Designer", "Developer", "None"]), one("First-month priority", ["Campaign launch", "Improvement of existing work", "Ongoing program"], { ...need, other: true }), date("Start date")],
      ["Contact details", ...who([company, number]), website],
    ], { title: "Retainer inquiry", intro: "Outline the work and receive a fixed monthly plan.", button: "Request plan", ...end("Retainer inquiry received", "We will send a fixed-price plan within three business days.") }),
  },
  {
    id: "website", name: "Website project brief", kind: "lead", about: "Features, budget and launch date of a new website",
    form: () => build([
      ["Project", site("Current website", { save: "website", placeholder: "company.com" }), many("Required features", ["Blog", "Online store", "Booking", "Member area", "Multiple languages", "Search"], { other: true }), long("Reference websites", { placeholder: "One website per line" }), drop("Project budget", ["Under $5,000", "$5,000 to $15,000", "$15,000 to $50,000", "Over $50,000"], need), date("Launch date"), files("Brand files")],
      ["Contact details", ...who([company, number])],
    ], { title: "Website project brief", intro: "", button: "Submit brief", ...end("Project brief received", "We will contact you within one business day to review it together.") }),
  },
  {
    id: "transition", name: "Agency transition inquiry", kind: "lead", about: "A confidential move from another agency",
    form: () => build([
      ["Current agency", one("Primary reason for the change", ["Performance", "Responsiveness", "Cost", "Team turnover"], { ...need, other: true }), many("Services currently provided", SERVICES, { ...need, other: true }), date("Contract end date")],
      ["Transition", one("Ownership of accounts", ["Our company", "The agency", "Unknown"], { ...need, help: "Website, domain name, analytics and ad accounts" }), long("Work that must continue without interruption")],
      ["Contact details", ...who([company, number]), website],
    ], { title: "Agency transition", intro: "Your inquiry is confidential. We do not contact your current agency.", button: "Request transition plan", ...end("Inquiry received in confidence", "A director will reply within one business day.") }),
  },
  {
    id: "brief", name: "Content brief", kind: "client", about: "Audience, message, deliverables and deadline",
    form: () => build([["", text("Project name", need), many("Deliverables", ["Article", "Landing page", "Case study", "Newsletter", "Social posts"], { ...need, other: true }), long("Target audience", need), long("Key message", need), date("Deadline", need), files("Reference files")]], { title: "Content brief", button: "Submit brief", ...end("Brief received", "We will confirm scope and timing within one business day.") }),
  },
  {
    id: "checkin", name: "Monthly check-in", kind: "client", about: "Satisfaction and priorities for next month",
    form: () => build([["", scale("Satisfaction with this month's work", need), long("Reason for the rating", { when: ["Satisfaction with this month's work", "filled"] }), long("Requested changes"), text("Top priority for next month")]], { title: "Monthly check-in", intro: "Three short questions about this month.", button: "Submit check-in", ...end("Feedback received", "Thank you. We will discuss your comments on our next call.") }),
  },
  {
    id: "testimonial", name: "Testimonial request", kind: "client", about: "A quote with permission to publish it",
    form: () => build([["", scale("Overall rating", need), long("Results of our work together", { ...need, placeholder: "Figures and examples are welcome" }), text("Name and job title, as published", need), files("Photo or logo"), tick("Permission to publish this testimonial", need)]], { title: "Testimonial", intro: "", button: "Submit testimonial", ...end("Testimonial received", "Thank you for your support.") }),
  },
];
