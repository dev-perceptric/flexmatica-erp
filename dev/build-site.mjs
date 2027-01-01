// Writes the website: public/site/<page>.html from dev/site/pages.mjs, the menus and foot into the homepage, and the sitemap.
// Run it after changing anything in dev/site, site.css or site.js: node dev/build-site.mjs
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as parts from "./site/parts.mjs";

const at = new URL("../public/site/", import.meta.url).pathname, read = (f) => readFileSync(at + f, "utf8"), write = (f, t) => (!existsSync(at + f) || read(f) !== t) && writeFileSync(at + f, t);
// A new address whenever the file changes, so nobody keeps an old one.
const mark = (f) => `/site/${f}?v=${createHash("sha256").update(read(f)).digest("hex").slice(0, 8)}`;
/** The width and height in a WebP file's first bytes. */
const webp = (f) => { const b = readFileSync(at + f), kind = b.toString("latin1", 12, 16); return kind === "VP8X" ? [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1] : kind === "VP8L" ? [(b.readUInt32LE(21) & 0x3fff) + 1, ((b.readUInt32LE(21) >> 14) & 0x3fff) + 1] : [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; };
parts.setSizes(Object.fromEntries(["", "app/"].flatMap((d) => readdirSync(at + d).filter((f) => f.endsWith(".webp")).map((f) => [d + f.slice(0, -5), webp(d + f)]))));
const { PAGES } = await import("./site/pages.mjs");

const look = `<link rel="stylesheet" href="${mark("site.css")}"><script src="${mark("site.js")}" defer></script>`;
const put = (html, name, body) => { const a = `<!--${name}-->`, b = `<!--/${name}-->`, i = html.indexOf(a), e = html.indexOf(b); if (i < 0 || e < i) throw new Error(`the homepage has no place for ${name}`); return html.slice(0, i) + a + body + html.slice(e); };
const home = put(put(put(read("index.html"), "look", look), "bar", parts.bar("/")), "foot", parts.foot("/"));
write("index.html", home);
/** A whole section of the homepage, for a page that shows the same. */
const part = (id) => { const i = home.search(new RegExp(`<section[^>]* id="${id}"`)); return home.slice(i, home.indexOf("</section>", i) + 10); };
const text = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

for (const p of PAGES) {
  const url = `https://flexmatica.com/${p.slug}`;
  if (p.title.length > 65 || p.desc.length > 165) throw new Error(`${p.slug}: title ${p.title.length}, description ${p.desc.length}`);
  write(`${p.slug}.html`, `<!DOCTYPE html>
<!-- Made by dev/build-site.mjs from dev/site/pages.mjs. Change it there. -->
<html lang="en"><head><meta charset="utf-8"><title>${text(p.title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="${text(p.desc)}">
<link rel="canonical" href="${url}"><link rel="icon" href="/site/icon.svg" type="image/svg+xml">
<meta property="og:type" content="website"><meta property="og:url" content="${url}"><meta property="og:title" content="${text(p.title)}"><meta property="og:description" content="${text(p.desc)}"><meta property="og:image" content="https://flexmatica.com/site/share.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="/site/fonts/zilla-slab-latin-300-normal.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/site/fonts/hanken-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
${look}</head><body>
${parts.bar(`/${p.slug}`)}
<main id="top">
${p.art ? parts.hero(p).replace('loading="lazy"', 'fetchpriority="high"') : ""}
${p.body(part)}
${p.next ? parts.next(p.nextHead ?? ["Works well", "together with"], p.next) : ""}
${parts.end(`/${p.slug}`, p.faq, p.last)}
</main></body></html>
`);
}
const made = PAGES.map((p) => `${p.slug}.html`), extra = readdirSync(at).filter((f) => f.endsWith(".html") && f !== "index.html" && !made.includes(f));
if (extra.length) throw new Error(`pages nobody makes: ${extra.join(", ")}`);
// What the menus lead to must exist.
for (const [a] of parts.ALL) if (!a.startsWith("/#") && a !== "/blog" && !made.includes(`${a.slice(1)}.html`)) throw new Error(`no page for ${a}`);
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${["", ...PAGES.map((p) => p.slug)].map((s) => `  <url><loc>https://flexmatica.com/${s}</loc></url>`).join("\n")}
</urlset>
`);
console.log(`${PAGES.length + 1} pages`);
