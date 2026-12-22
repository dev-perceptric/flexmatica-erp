// Every word and link on the homepage that is likely to change.

// Two features wait for a fix in the app: stock counts don't drop after shipping, and invoice balances don't drop after a
// payment. Until this is true they stay off the page. A preview built with NEXT_PUBLIC_DRAFT=1 still shows them.
export const STOCK_AND_INVOICES_FIXED = false;
const SHOW_ALL = STOCK_AND_INVOICES_FIXED || process.env.NEXT_PUBLIC_DRAFT === "1";

export const LINKS = {
  demo: "https://perceptric.com/contact/",
  login: "https://app.flexmatica.com/login",
};

export const TITLE = "Flexmatica | The ERP that fits your business";
export const LEDE = "Run stock, sales, customers and your team in one system, set up around the way you work.";
export const WORDS = ["business", "warehouse", "workshop", "company", "team"];

type Feature = { name: string; text: string; soon?: boolean; needsFix?: boolean };
type Group = { id: string; name: string; line: string; features: Feature[] };
const ALL = [
  { id: "stock", name: "Stock", line: "Know what you have and where it is.", features: [
    { name: "Stock by location", text: "See quantities for each warehouse and shelf.", needsFix: true },
    { name: "Receiving", text: "Record goods when they arrive and where they're stored." },
    { name: "Low-stock list", text: "See which items have reached their reorder level." },
  ] },
  { id: "sales", name: "Sales", line: "Manage each sale from quote to payment.", features: [
    { name: "Quotes and orders", text: "Create a quote and turn it into an order." },
    { name: "Pricing", text: "Set different prices by customer or quantity." },
    { name: "Invoices and payments", text: "Send invoices and see what's been paid.", needsFix: true },
  ] },
  { id: "customers", name: "Customers", line: "Keep everything about a customer in one place.", features: [
    { name: "Customer records", text: "Store companies, contacts, deals and tasks." },
    { name: "Customer portal", text: "Give customers their own login." },
    { name: "Support and warranty claims", text: "Receive and track customer requests." },
  ] },
  { id: "team", name: "Team", line: "Manage your staff and their access.", features: [
    { name: "Roles and permissions", text: "Choose what each person can see and do." },
    { name: "Time tracking", text: "Record the hours your staff work." },
    { name: "Activity history", text: "See who changed what, and when." },
  ] },
  { id: "custom", name: "Customization", line: "Set up the system to match your business.", features: [
    { name: "Custom fields", text: "Add the details you need to any main record." },
    { name: "Custom record types", text: "Create new kinds of records without code." },
    { name: "Workflows", text: "Set the steps a task should follow." },
  ] },
  { id: "ai", name: "AI and connections", line: "Reduce manual entry and connect your other software.", features: [
    { name: "Orders from email", text: "AI drafts an order from an email, and you approve it.", soon: true },
    { name: "AI assistant", text: "Ask questions about your products and customers.", soon: true },
    { name: "API and webhooks", text: "Send data to and from other software." },
  ] },
] satisfies Group[];
export const GROUPS: Group[] = (ALL as Group[]).map((g) => ({ ...g, features: g.features.filter((f) => SHOW_ALL || !f.needsFix) }));

// Before: how the work is spread out today. After: where the same work lives in Flexmatica.
export const MESS = [
  { before: "stock_FINAL_v7.xlsx", after: "Stock", icon: "stock", kind: "sheet" },
  { before: "Re: Re: Where is my order?", after: "Orders", icon: "orders", kind: "mail" },
  { before: "Call Dana back!!", after: "Customers", icon: "customers", kind: "note" },
  { before: "New prices, use this one", after: "Prices", icon: "prices", kind: "sheet" },
  { before: "Who changed this?", after: "History", icon: "history", kind: "chat" },
  { before: "Invoice 1041 (paid?)", after: "Invoices", icon: "invoices", kind: "paper" },
] as const;

// Closest fits first. Retail, online sellers, rental, and install and repair wait until the app has what they need: a
// checkout screen, shop connections, bookings and returns, and job scheduling.
export const WHO = [
  { photo: "wholesale", alt: "A box being handed over and checked on a tablet", name: "Wholesalers", text: "Stock, customer prices and orders in one place.", like: "Food and drink, clothing, auto parts, building supplies" },
  { photo: "import", alt: "Rows of shipping containers seen from above", name: "Importers and exporters", text: "Track lots, currencies and EU deforestation records.", like: "General importers, sourcing agents, coffee and timber traders" },
  { photo: "equipment", alt: "Pliers standing in a wooden tool rack", name: "Equipment sellers", text: "Follow each sale from quote to warranty claim.", like: "Machinery, tools, appliances, solar, spare parts" },
  { photo: "trades", alt: "A builder in a safety vest holding rolled-up plans", name: "Builders and trades", text: "Keep quotes, materials and invoices together.", like: "Builders, landscapers, interior fit-out, sign companies" },
  { photo: "services", alt: "Two colleagues talking over a laptop", name: "Service companies", text: "Quote the work, record the hours and send the invoice.", like: "Agencies, consultants, IT services, cleaning" },
  { photo: "organizations", alt: "A doctor smiling at a patient", name: "Organizations", text: "Look after supplies, contacts and staff.", like: "Schools, clinics, nonprofits, clubs" },
];

export const QUESTIONS = [
  ["What is an ERP?", "It's one system for running your business. Your customers, orders, stock and invoices live together, so you don't have to copy things between apps and spreadsheets."],
  ["Is it only for big companies?", "No. It's for growing businesses that have outgrown spreadsheets and disconnected apps."],
  ["Can we change it to match how we work?", "Yes. Add your own fields, create your own kinds of records and set the steps a task should follow."],
  ["Do we have to use all of it?", "No. Start with the parts you need today and add more when you're ready."],
  ["How do we get started?", "Book a demo and show us how your business runs. We'll show you how Flexmatica would fit, and tell you if it doesn't."],
];
