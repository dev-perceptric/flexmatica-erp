// What every page of the website shares: the menus, the foot, the icons and the building blocks. dev/build-site.mjs puts them together.
import { missing } from "./legal.mjs";
export const APP = "https://app.flexmatica.com/login";
const I = {
  check: "m5 12.5 4.5 4.5L19 7.5", plus: "M12 5v14M5 12h14", down: "m6 9 6 6 6-6", go: "M4 12h15M13 6l6 6-6 6", menu: "M4 7h16M4 12h16M4 17h16", close: "M6 6l12 12M18 6 6 18",
  bank: "M4 10h16L12 4zM6 10v8M10 10v8M14 10v8M18 10v8M4 20h16", again: "M4 12a8 8 0 0 1 13.7-5.7L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.7L4 15.5M4 20v-4.5h4.5", card: "M3 6h18v12H3zM3 10h18M7 14.5h3",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1", board: "M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v12h-4z", people: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-4 2-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M18 14c3 .5 4 3 4 6",
  tray: "M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5", page: "M4 4h16v16H4zM4 9h16M8 13h8M8 16h5", clock: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l3 2M9 2h6", bolt: "M13 3 5 14h6l-1 7 8-11h-6z", book: "M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14",
  into: "M4 12h11M11 7l5 5-5 5M20 4v16", slides: "M3 4h18M5 4v11h14V4M12 15v3M8 21l4-3 4 3", bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4", form: "M4 5h16v5H4zM4 14h16v5H4zM8 7.5v.01M8 16.5v.01", date: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h3",
  bill: "M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6", sign: "M6 3h9l4 4v14H6zM15 3v4h4M9 11h6M9 16c1.5-2 2.5 2 4 0s2 0 2 0", chart: "M4 20V4M4 20h16M8 16v-5M12 16V7M16 16v-3", lock: "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3M12 15v2", eye: "M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  chat: "M4 5h16v11H11l-5 4v-4H4zM8 9h8M8 12h5", globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3.5 6 3.5 9s-.5 6-3.5 9c-3-3-3.5-6-3.5-9s.5-6 3.5-9", tag: "M4 4h8l8 8-8 8-8-8zM8 8v.01", list: "M9 6h11M9 12h11M9 18h11M4 6v.01M4 12v.01M4 18v.01", up: "M4 18 10 12l4 4 6-8M15 8h5v5", file: "M6 3h9l4 4v14H6zM15 3v4h4M9 12h6M9 16h6", mail: "M3 6h18v12H3zM3 7l9 7 9-7", look: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5",
};
export const icon = (n) => { if (!I[n]) throw new Error(`no icon ${n}`); return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`; };

/** The menus, and the same groups in the foot. An address, a name and what it's for. */
export const PRODUCT = [
  ["Win the client", [["/client-management", "Client management", "Every client, lead and deal in one list"], ["/proposal-software", "Proposals", "Drafted from your call notes"], ["/electronic-signatures", "Contracts and signatures", "Signed on a phone or computer"], ["/lead-forms", "Forms", "Lead forms and client questionnaires"], ["/meeting-scheduling", "Meeting booking", "A link that shows your free times"]]],
  ["Get paid", [["/recurring-billing", "Monthly billing", "Retainers charged automatically"], ["/agency-invoicing", "Invoices and payment plans", "One-time work, paid in full or in parts"]]],
  ["Do the work", [["/agency-project-management", "Project management", "Tasks beside what was sold"], ["/time-tracking", "Time tracking and workload", "Planned hours next to real ones"], ["/client-portal", "Client portal", "A private page for each project"], ["/workflow-automation", "Automations", "Rules for the steps you repeat"]]],
  ["Stay on top of it", [["/agency-reporting", "Reports", "Revenue, forecast and unpaid invoices"], ["/chatgpt-and-claude", "ChatGPT and Claude", "Ask questions about your clients"]]],
];
export const WHO = [["/seo-agencies", "SEO agencies", "Retainers, audits and repeating work"], ["/ppc-agencies", "Paid ads agencies", "Fees that follow the ad spend"], ["/content-and-social-agencies", "Content and social agencies", "Packages, briefs and approvals"], ["/web-design-agencies", "Web design agencies", "Milestone payments and care plans"], ["/freelancers", "Freelancers and new agencies", "A simple start for one or two people"]];
export const MORE = [["/blog", "Blog", "Guides, templates and tool comparisons"], ["/#month", "How it works", "From the proposal to the first payment"], ["/switch", "Switch to Flexmatica", "Bring your clients and projects along"], ["/#answers", "FAQ", "Short answers to common questions"]];
export const ALL = [...PRODUCT.flatMap(([, l]) => l), ...WHO, ...MORE, ["/pricing", "Pricing", "Three plans, by the size of your team"]];
const here = (at, a) => (at === a ? ' aria-current="page"' : "");
const rich = (at, l) => `<ul>${l.map(([a, n, t]) => `<li><a href="${a}"${here(at, a)}><b>${n}</b><span>${t}</span></a></li>`).join("")}</ul>`;
const plain = (at, l) => `<ul>${l.map(([a, n]) => `<li><a href="${a}"${here(at, a)}>${n}</a></li>`).join("")}</ul>`;
const menu = (name, body) => `<details name="menu"><summary>${name}${icon("down")}</summary><div class="drop"><div class="wrap">${body}</div></div></details>`;
export const bar = (at) => `<header><div class="wrap"><a class="logo" href="/"><i>F</i>Flexmatica</a><nav class="bar1" aria-label="Main">
${menu("Product", `<div class="cols">${PRODUCT.map(([g, l]) => `<div><h2>${g}</h2>${rich(at, l)}</div>`).join("")}</div>`)}
${menu("Who it's for", `<div class="flat"><h2>By type of agency</h2>${rich(at, WHO)}</div>`)}
<a href="/pricing"${here(at, "/pricing")}>Pricing</a>
${menu("Resources", `<div class="flat"><h2>Learn and get started</h2>${rich(at, MORE)}</div>`)}</nav>
<a class="btn line" href="${APP}">Sign in</a><a class="btn" href="${APP}?new">Get started</a>
<details class="burger"><summary aria-label="Menu"><span class="o">${icon("menu")}</span><span class="x">${icon("close")}</span></summary><nav class="sheet" aria-label="All pages"><div><h2>Plans</h2>${plain(at, [["/pricing", "Pricing"]])}</div>${[...PRODUCT, ["Who it's for", WHO], ["Resources", MORE]].map(([g, l]) => `<div><h2>${g}</h2>${plain(at, l)}</div>`).join("")}<p class="acts"><a class="btn" href="${APP}?new">Get started</a><a class="btn line" href="${APP}">Sign in</a></p></nav></details></div></header>`;
export const foot = (at) => `<div class="foot"><a class="logo" href="/"><i>F</i>Flexmatica</a><p class="soft">Client billing and project management for agencies</p><div class="cols5">${[["Win the client", PRODUCT[0][1]], ["Get paid", PRODUCT[1][1], "Stay on top of it", PRODUCT[3][1]], ["Do the work", PRODUCT[2][1]], ["Who it's for", WHO], ["Company", [["/pricing", "Pricing"], ...MORE, [APP, "Sign in"], [`${APP}?new`, "Get started"]]]].map(([g, l, g2, l2]) => `<div><b>${g}</b>${plain(at, l)}${g2 ? `<b class="also">${g2}</b>${plain(at, l2)}` : ""}</div>`).join("")}</div>${missing.length ? "" : `<p class="rules"><a href="/privacy"${here(at, "/privacy")}>Privacy policy</a><a href="/terms"${here(at, "/terms")}>Terms of service</a></p>`}<small>Fieldnote and its clients are a sample agency. The chats are examples. ChatGPT is a trademark of OpenAI and Claude is a trademark of Anthropic. Neither company sponsors or endorses Flexmatica, and the same goes for the other apps named here.</small></div>`;

/* The building blocks. A heading is two halves: the first in the slab, the second in the sans. */
export const h = ([a, b], tag = "h2", more = "") => `<${tag}${more}>${a} <b>${b}</b></${tag}>`;
const sizes = {};
export const setSizes = (o) => Object.assign(sizes, o);
const size = (src) => { if (!sizes[src]) throw new Error(`no picture ${src}`); const [w, t] = sizes[src]; return `src="/site/${src}.webp" width="${w}" height="${t}"`; };
export const win = (src, alt, more = "") => `<div class="win ${more}"><div aria-hidden="true"><i></i><i></i><i></i></div><img ${size(src)} alt="${alt}" loading="lazy"></div>`;
export const phone = (src, alt, more = "") => `<div class="phone ${more}"><img ${size(src)} alt="${alt}" loading="lazy"></div>`;
export const slip = (tag, title, sub, rows) => `<div class="slip"><span class="tag">${icon("check")}${tag}</span><p class="n ${/^\$/.test(title) ? "" : "t"}">${title}</p><p class="soft">${sub}</p>${rows.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("")}</div>`;
export const art = (body, light) => `<div class="art${light ? " light" : ""}"><canvas data-wave="${light ? "#aeb8b2" : "#3f4743"}"></canvas>${body}</div>`;
export const ticks = (l) => `<ul class="ticks">${l.map((t) => `<li>${icon("check")}<span>${t}</span></li>`).join("")}</ul>`;
const words = (p) => [].concat(p).map((t) => `<p>${t}</p>`).join("");
export const row = (head, p, picture, { list, flip } = {}) => `<div class="row${flip ? " flip" : ""}"><div>${h(head)}${words(p)}${list ? ticks(list) : ""}</div>${art(picture, true)}</div>`;
export const rows = (...l) => `<section><div class="wrap">${l.join("\n")}</div></section>`;
export const facts = (...l) => `<div class="wrap" style="padding-top:clamp(40px,4.5vw,64px)"><div class="plus"><i></i><i></i><i></i><i></i><ul class="facts">${l.map(([i, t]) => `<li>${icon(i)}${t}</li>`).join("")}</ul></div></div>`;
export const sched = (head, p, list) => `<section class="pale"><div class="wrap sched"><div>${h(head, "h2", ' class="h2"')}${words(p)}</div><ol>${list.map(([at, t, x]) => `<li><span class="at">${at}</span><div><h3>${t}</h3><p>${x}</p></div></li>`).join("")}</ol></div></section>`;
export const grid = (head, list, { p, tight } = {}) => `<section${tight ? ' class="tight"' : ""}><div class="wrap">${p ? `<div class="lead">${h(head, "h2", ' class="h2"')}<p class="soft">${p}</p></div>` : h(head, "h2", ' class="h2"')}<ul class="more six${list.length === 4 ? " g4" : ""}">${list.map(([i, t, x]) => `<li><h3>${icon(i)}${t}</h3><p>${x}</p></li>`).join("")}</ul></div></section>`;
export const table = (head, p, [top, ...body], pale) => `<section${pale ? ' class="pale"' : ""}><div class="wrap"><div class="lead">${h(head, "h2", ' class="h2"')}<p class="soft">${p}</p></div><div class="tab" tabindex="0" role="region" aria-label="${head.join(" ")}"><table><thead><tr>${top.map((t) => `<th scope="col">${t}</th>`).join("")}</tr></thead><tbody>${body.map(([a, ...r]) => `<tr><th scope="row">${a}</th>${r.map((t) => `<td>${t}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div></section>`;
export const next = (head, l) => `<section><div class="wrap">${h(head, "h2", ' class="h2"')}<ul class="next">${l.map((a) => { const x = ALL.find((y) => y[0] === a); if (!x) throw new Error(`no page ${a}`); return `<li><a href="${a}"><b>${x[1]}</b><span>${x[2]}</span>${icon("go")}</a></li>`; }).join("")}</ul></div></section>`;
export const end = (at, faq, last) => `<section class="end" id="answers"><div class="wrap">${h(["Frequently asked", "questions"])}<div class="faq">${faq.map(([q, a], i) => `<details${i ? "" : " open"}><summary>${q}${icon("plus")}</summary><p>${a}</p></details>`).join("\n")}</div><div class="last">${h(last)}<a class="btn white" href="${APP}?new">Get started</a></div>
<canvas class="name" id="name" role="img" aria-label="Flexmatica, as a signature"></canvas>
${foot(at)}</div></section>`;
export const hero = (p) => `<section class="hero sub"><div class="wrap"><div class="words">${h(p.h, "h1")}<p>${p.p}</p><div class="acts"><a class="btn" href="${APP}?new">Get started</a><a class="btn line" style="--on:var(--pale)" href="/pricing">See pricing</a></div><p class="from">${icon("check")}${p.mixed ? "Free for 14 days. Client pages, time tracking and automations start with the Agency plan." : p.plan ? `Included in the ${p.plan} plan and up. Every plan is free for 14 days.` : "Included in every plan, and free to try for 14 days"}</p></div>${art(p.art)}</div></section>`;
