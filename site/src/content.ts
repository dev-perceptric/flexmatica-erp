// Every word and link on the homepage that is likely to change.

// Buying from suppliers isn't built in the app yet. Set this to true once it is: the heading text gains "purchasing" and
// the product section gains its tab.
export const PURCHASING = false;

export const LINKS = {
  demo: "https://perceptric.com/contact/",
  login: "https://app.flexmatica.com/login",
};

export const TITLE = "Flexmatica | The ERP that fits your business";
export const LEDE = `Run sales, ${PURCHASING ? "purchasing, " : ""}stock and approvals in one system, set up around the way you work.`;
export const WORDS = ["business", "shop", "warehouse", "bakery", "workshop", "team"];

// Before: how the work is spread out today. After: where the same work lives in Flexmatica.
export const MESS = [
  { before: "stock_FINAL_v7.xlsx", after: "Stock", icon: "stock", kind: "sheet" },
  { before: "Re: Re: Where is my order?", after: "Orders", icon: "orders", kind: "mail" },
  { before: "Call Dana back!!", after: "Customers", icon: "customers", kind: "note" },
  { before: "New prices, use this one", after: "Prices", icon: "prices", kind: "sheet" },
  { before: "Who said yes to this?", after: "Approvals", icon: "approvals", kind: "chat" },
  { before: "Invoice 1041 (paid?)", after: "Invoices", icon: "invoices", kind: "paper" },
] as const;

export const WHO = [
  { photo: "shops", alt: "A woman standing between rails of clothes in her shop", name: "Shops", text: "See what's on the shelf and who's buying it." },
  { photo: "makers", alt: "Hands guiding fabric through a sewing machine", name: "Makers", text: "Keep products, stock and orders in step." },
  { photo: "wholesale", alt: "A box being handed over and checked on a tablet", name: "Wholesalers", text: "Give every customer the right price." },
  { photo: "online", alt: "Hands taping a box shut", name: "Online sellers", text: "Know what to pack and what's left." },
  { photo: "food", alt: "A man in a hat and a blue apron", name: "Food and drink", text: "Keep track of what's fresh and where it is." },
  { photo: "repairs", alt: "A man looking up a bike on his laptop beside a bike wheel", name: "Repairs and services", text: "Keep every customer and job in one place." },
];

export const QUESTIONS = [
  ["What is an ERP?", "It's one system for running your business. Your customers, orders, stock and invoices live together, so you don't have to copy things between apps and spreadsheets."],
  ["Is it only for big companies?", "No. It's for growing businesses that have outgrown spreadsheets and disconnected apps."],
  ["Can we change it to match how we work?", "Yes. Add your own fields, name your own stages and choose which steps need a yes from someone."],
  ["Do we have to use all of it?", "No. Start with the parts you need today and add more when you're ready."],
  ["How do we get started?", "Book a demo and show us how your business runs. We'll show you how Flexmatica would fit, and tell you if it doesn't."],
];
