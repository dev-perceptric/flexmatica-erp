// Every word and link on the homepage that is likely to change.

// Two features wait for a fix in the app: stock counts don't drop after shipping, and invoice balances don't drop after a
// payment. Until this is true they stay off the page. A preview built with NEXT_PUBLIC_DRAFT=1 still shows them.
export const STOCK_AND_INVOICES_FIXED = false;
const SHOW_ALL = STOCK_AND_INVOICES_FIXED || process.env.NEXT_PUBLIC_DRAFT === "1";

export const LINKS = {
  demo: "https://perceptric.com/contact/",
  login: "https://app.flexmatica.com/login",
};

export const TITLE = "Flexmatica | Flexible ERP that fits your business";
export const LEDE = "A flexible ERP for growing businesses. Flexmatica gives you ready-made parts for stock, sales, customers and your team, and lets you change them to match how you work.";

export const NEWS = [
  { text: "Coming soon: AI that turns customer emails into orders.", link: "See how it works", href: "#soon" },
  { text: "Connect your other software with the Flexmatica API.", link: "Learn more", href: "#connect" },
];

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

// Closest fits first. Retail, online sellers, rental, and install and repair wait until the app has what they need: a
// checkout screen, shop connections, bookings and returns, and job scheduling.
export const WHO = [
  { id: "wholesale", name: "Wholesalers", short: "Stock, customer prices and orders in one place.", alt: "A box being handed over and checked on a tablet",
    say: "Keep stock, customer prices and orders together, and run your whole wholesale business on one system.", points: [
      ["prices", "Price for every customer", "Set different prices by customer or quantity."],
      ["stock", "Avoid running out", "See which items have reached their reorder level."],
      ["sales", "Turn quotes into orders", "Create a quote, then make it an order when they say yes."],
      ["customers", "Look after customers", "Give them their own login and track every request."]] },
  { id: "import", name: "Import and export", short: "Lots, currencies and EU deforestation records.", alt: "Rows of shipping containers seen from above",
    say: "Follow your goods from arrival to sale, with lots, currencies and EU deforestation records in one place.", points: [
      ["stock", "Track goods by lot", "Know which lot each item belongs to."],
      ["money", "Trade in more currencies", "Work in the currencies you buy and sell in."],
      ["records", "Keep EU records", "Store the deforestation records for the goods you trade."],
      ["place", "Record every arrival", "Note what came in and where it's stored."]] },
  { id: "equipment", name: "Equipment sellers", short: "Every sale, from quote to warranty claim.", alt: "Pliers standing in a wooden tool rack",
    say: "Follow every sale from the first quote to the last warranty claim, and keep spare parts on the shelf.", points: [
      ["sales", "Turn quotes into orders", "Create a quote, then make it an order when they say yes."],
      ["claims", "Handle warranty claims", "Receive each claim and see where it stands."],
      ["stock", "Keep parts in stock", "See which parts have reached their reorder level."],
      ["customers", "Know every customer", "Keep contacts, deals and tasks together."]] },
  { id: "trades", name: "Builders and trades", short: "Quotes, materials and invoices together.", alt: "A builder in a safety vest holding rolled-up plans",
    say: "Keep quotes, materials and invoices together, so nothing about a job gets lost between the office and the site.", points: [
      ["sales", "Quote the work", "Create a quote and turn it into an order."],
      ["stock", "Track materials", "Record what arrives and where it's stored."],
      ["time", "Record hours", "Keep track of the time your staff work."],
      ["custom", "Match your process", "Add your own fields and set the steps to follow."]] },
  { id: "services", name: "Service companies", short: "Quotes, staff time and invoices.", alt: "Two colleagues talking over a laptop",
    say: "Quote the work, record the hours and send the invoice, all from one system.", points: [
      ["sales", "Quote the work", "Create a quote and turn it into an order."],
      ["time", "Record hours", "Keep track of the time your staff work."],
      ["invoices", "Send invoices", "Bill clients from the same place you quoted them."],
      ["customers", "Know every client", "Keep contacts, deals and tasks together."]] },
  { id: "organizations", name: "Organizations", short: "Supplies, contacts and staff.", alt: "A doctor smiling at a patient",
    say: "Look after supplies, contacts and staff at your school, clinic, nonprofit or club without juggling spreadsheets.", points: [
      ["stock", "Track supplies", "See what's getting low before you run out."],
      ["customers", "Keep contacts together", "Store people, companies and tasks in one place."],
      ["access", "Control access", "Choose what each person can see and do."],
      ["custom", "Keep your own records", "Create new kinds of records without code."]] },
] as const;

export const QUESTIONS = [
  ["What is Flexmatica?", "Flexmatica is an ERP: one system for running your business. Your stock, sales, customers and team live together, set up around the way you already work."],
  ["Do I have to replace the tools I use today?", "No. Start with the parts you need and add others when you're ready. Our API and webhooks can send data to and from your other software."],
  ["Can we change it to match how we work?", "Yes. Add your own fields, create your own kinds of records and set the steps a task should follow. You don't need code for any of it."],
  ["Is it only for big companies?", "No. It's for growing businesses that have outgrown spreadsheets and disconnected apps."],
  ["What will the AI do?", "It will draft orders from customer emails for you to approve, and answer questions about your products and customers. Both are coming soon."],
  ["How do we get started?", "Get a demo and show us how your business runs. We'll show you how Flexmatica would fit, and tell you if it doesn't."],
];
