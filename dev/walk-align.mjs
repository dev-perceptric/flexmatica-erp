// Opens every screen of the app and checks that the title, the tabs, the bar and the content start on one line.
// Needs an agency with a client, a quote, an invoice and forms, and the app. Run with:
// EMAIL=<its owner> WS=<its id> node --env-file=.env.local dev/walk-align.mjs <folder for screenshots> [width,width]
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { admin, api, APP } from "../tests/live/kit.mjs";

const { chromium } = createRequire("/")("playwright");
const out = process.argv[2] ?? "walk";
const widths = (process.argv[3] ?? "1470,390").split(",").map(Number);
mkdirSync(out, { recursive: true });
const first = async (path) => (await api(admin, "GET", `${path}&limit=1`)).data?.[0]?.id;
const ws = process.env.WS;
const at = `workspace_id=eq.${ws}&select=id`;
const client = await first(`companies?order=created_at.desc&${at}`);
const ids = {
  draft: await first(`quotes?status=eq.draft&${at}`), signed: await first(`quotes?status=eq.signed&proposal=neq.[]&${at}`), sale: await first(`sales?number=not.is.null&${at}`), saleDraft: await first(`sales?number=is.null&${at}`),
  form: await first(`forms?kind=eq.lead&${at}`), contract: await first(`contracts?${at}`), template: await first(`proposal_templates?${at}`),
  alone: await first(`agreements?status=eq.signed&${at}`), aloneDraft: await first(`agreements?status=eq.draft&${at}`),
};
const pages = {
  home: "/", clients: "/clients", people: "/people", deals: "/deals", meetings: "/meetings", "meeting-types": "/meetings/types", availability: "/meetings/availability",
  forms: "/forms", submissions: "/forms/submissions", "form-templates": "/forms/templates", quotes: "/quotes", proposals: "/proposals", "proposal-templates": "/proposals/templates", "proposal-new": "/proposals/new",
  contracts: "/contracts", "contract-templates": "/contracts/templates", invoices: "/invoices", scheduled: "/invoices/scheduled", payments: "/payments",
  ...Object.fromEntries(["agency", "brand", "signature", "payments", "services", "team", "chatgpt", "fields"].map((p) => [`settings-${p}`, `/settings/${p}`])),
  ...(client ? Object.fromEntries(["", "billing", "quotes", "contracts", "forms", "notes", "tasks", "proposals"].map((p) => [`client-${p || "activity"}`, `/clients/${client}/${p}`])) : {}),
  ...(ids.draft ? { "quote-draft": `/quotes/${ids.draft}` } : {}), ...(ids.signed ? { "quote-signed": `/quotes/${ids.signed}` } : {}),
  ...(ids.sale ? { invoice: `/invoices/${ids.sale}` } : {}), ...(ids.saleDraft ? { "invoice-draft": `/invoices/${ids.saleDraft}` } : {}),
  ...(ids.form ? Object.fromEntries(["", "logic", "share", "submissions", "settings"].map((p) => [`form-${p || "build"}`, `/forms/${ids.form}/${p}`])) : {}),
  ...(ids.alone ? { "contract-signed": `/contracts/sign/${ids.alone}` } : {}), ...(ids.aloneDraft ? { "contract-draft": `/contracts/sign/${ids.aloneDraft}` } : {}),
  ...(ids.contract ? { contract: `/contracts/${ids.contract}` } : {}), ...(ids.template ? { template: `/proposals/${ids.template}` } : {}),
};
const browser = await chromium.launch();
let off = 0;
const lines = [];
await Promise.all(widths.map(async (width) => {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
  const login = await context.newPage();
  await login.goto(`${APP}/login`);
  await login.getByLabel("Email", { exact: true }).fill(process.env.EMAIL);
  await login.getByLabel("Password").fill("long-enough-password");
  await login.keyboard.press("Enter");
  await login.getByRole("heading", { name: "Home" }).waitFor();
  const list = Object.entries(pages);
  await Promise.all(Array.from({ length: 4 }, async () => {
    const page = await context.newPage();
    page.on("pageerror", (e) => { off++; lines.push(`${width} error: ${e.message}`); });
    for (let next = list.shift(); next; next = list.shift()) {
      const [name, path] = next;
      await page.goto(APP + path);
      await page.locator("main header h1, main header button[title=Rename]").first().waitFor();
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${out}/${width}-${name}.png` });
      const x = await page.evaluate(() => {
        const main = document.querySelector("main");
        // Tabs and tables that slide sideways are read from their start.
        for (const el of main.querySelectorAll("*")) if (el.scrollLeft) el.scrollLeft = 0;
        const edge = main.getBoundingClientRect().left;
        /** Where the first thing one can see starts: words, an icon, a picture or a box with an edge. */
        const start = (box) => {
          let left = Infinity;
          const room = box ? box.getBoundingClientRect().width : 0;
          /** A box one can see the edge of: it has a line, a shadow or its own ground, and doesn't fill the page. */
          const edged = (el, s) => {
            const clear = (c) => /, 0\)$|^transparent$/.test(c);
            if (parseFloat(s.borderLeftWidth) && !clear(s.borderLeftColor)) return true;
            const r = el.getBoundingClientRect();
            // The ground behind the picked line of a menu is a highlight. Its words are what lines up.
            if (el.hasAttribute("aria-current") && el.closest("li")) return false;
            return r.left - edge > 1 && r.width < room - 2 && (/(?:rgba?|oklch|oklab|color|lab)\((?![^)]*(?:, 0|\/ 0)\))/.test(s.boxShadow) || (!clear(s.backgroundColor) && s.backgroundColor !== getComputedStyle(el.parentElement).backgroundColor && s.backgroundColor !== getComputedStyle(main).backgroundColor && el.tagName !== "SECTION"));
          };
          const see = (r) => { if (r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight) left = Math.min(left, r.left - edge); };
          const walk = (el) => {
            const s = getComputedStyle(el);
            if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0" || el.closest("[aria-hidden]:not(svg)") || (el.tagName === "SECTION" && s.textAlign === "center")) return;
            if (["svg", "IMG"].includes(el.tagName) || edged(el, s)) return see(el.getBoundingClientRect());
            // A field without an edge starts at its words.
            if (["INPUT", "TEXTAREA"].includes(el.tagName)) { const r = el.getBoundingClientRect(); return see({ left: r.left + parseFloat(s.paddingLeft), width: r.width, height: r.height, top: r.top, bottom: r.bottom }); }
            for (const n of el.childNodes) {
              if (n.nodeType === 1) walk(n);
              else if (n.nodeType === 3 && n.data.trim()) { const r = document.createRange(); r.selectNodeContents(n); see(r.getBoundingClientRect()); }
            }
          };
          if (box) walk(box);
          return left === Infinity ? null : Math.round(left);
        };
        const page = main.querySelector("header").parentElement;
        const [head, ...rest] = page.children;
        return { head: start(head), rest: rest.map(start), wide: document.documentElement.scrollWidth > innerWidth };
      });
      const all = [x.head, ...x.rest].filter((n) => n !== null);
      const bad = x.wide || new Set(all).size > 1;
      if (bad) off++;
      lines.push(`${bad ? "off " : "ok  "} ${width} ${name}: ${all.join(" / ")}${x.wide ? " too wide" : ""}`);
    }
  }));
}));
await browser.close();
console.log(lines.sort().join("\n"));
console.log(off ? `${off} off the line` : "all on one line");
