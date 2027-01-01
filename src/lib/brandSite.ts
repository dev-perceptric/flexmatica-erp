// What a website's HTML and CSS say about its brand. No network, so it's easy to test; lib/server/brand.ts reads the site.
import { parseHTML } from "linkedom";
import { contrast, hsl, NO_BRAND, type BrandPart } from "./brand.ts";
import { toHex } from "./cssColor.ts";

type Rule = { selector: string; decls: [string, string][] };
/** A stylesheet's rules, with @media and the like opened up. */
function rulesOf(css: string): Rule[] {
  const out: Rule[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const decls = m[2]!.split(";").flatMap((d): [string, string][] => { const at = d.indexOf(":"); return at < 1 ? [] : [[d.slice(0, at).trim().toLowerCase(), d.slice(at + 1).replace(/!important/i, "").trim()]]; });
    out.push({ selector: m[1]!.trim(), decls });
  }
  return out;
}
/** Colors that WordPress, Bootstrap, Swiper and the like put on every site they touch. */
const STOCK_VAR = /^--(wp--preset--(color--(black|white|cyan-bluish-gray|pale-|vivid-|luminous-|light-green-cyan)|gradient|duotone)|wp-admin|bs-|swiper-|bde-|woocommerce|plyr-|fa-)/;
const STOCK_RULE = /\.has-[\w-]*(color|background)|\.wp-(block-button__link|element-button|block-file)|swiper|cookie|cky-|cmplz|grecaptcha|:visited|::selection|hljs|tippy|select2/i;
const BUTTON = /\b(btn|button|cta)\b|btn-|-btn|button-|-button|type=["']?submit/i;
const LINK = /(^|[\s,>])a(?=[\s,:.[]|$)|primary|brand|accent/i;
const BRAND_VAR = /primary|brand|accent|(^|-)main(-|$)|highlight|cta/;
const COLOR = /#[0-9a-f]{3,8}\b|(?:rgb|hsl|oklch)a?\([^)]*\)/gi;
const vivid = (hex: string) => { const { s, l } = hsl(hex); return s > 0.25 && l > 0.12 && l < 0.88; };
const gap = (a: string, b: string) => { const d = Math.abs(hsl(a).h - hsl(b).h); return Math.min(d, 360 - d); };

/** Values with each var() filled in, however deep. */
function reader(rules: Rule[]) {
  const vars = new Map<string, string>();
  for (const r of rules) for (const [k, v] of r.decls) if (k.startsWith("--") && !vars.has(k)) vars.set(k, v);
  const fill = (v: string, deep = 0): string => (deep > 6 || !v.includes("var(") ? v : fill(v.replace(/var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g, (_, k: string, other?: string) => vars.get(k.toLowerCase()) ?? other ?? ""), deep + 1));
  return fill;
}

/** The main color, an accent, and the rest of the colors a site uses, from its CSS. `unsaid` names the ones it has none of. */
export function pickColors(css: string, themeColor?: string | null) {
  const rules = rulesOf(css);
  const fill = reader(rules);
  const score = new Map<string, number>();
  const add = (hex: string | null, n: number) => { if (hex) score.set(hex, (score.get(hex) ?? 0) + n); };
  for (const { selector, decls } of rules) {
    if (STOCK_RULE.test(selector)) continue;
    const button = BUTTON.test(selector);
    for (const [k, v] of decls) {
      if (k.startsWith("--")) {
        if (!STOCK_VAR.test(k) && BRAND_VAR.test(k) && !/foreground|-text|-on-|contrast/.test(k)) add(toHex(fill(v)), 8);
      } else if (/^(color|background|background-color|border-color|border|fill)$/.test(k)) for (const c of fill(v).match(COLOR) ?? []) add(toHex(c), button ? (k.startsWith("background") ? 6 : 1) : LINK.test(selector) ? 2 : 1);
    }
  }
  add(themeColor ? toHex(themeColor) : null, 6);
  // Shades of one color count together, so a color used in many tints wins over one used once more often.
  const ranked = [...score].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const bright = ranked.filter(vivid);
  const dark = ranked.filter((c) => !vivid(c) && hsl(c).l < 0.35);
  const primary = bright[0] ?? dark[0] ?? NO_BRAND.colors.primary;
  const accent = bright.find((c) => c !== primary && gap(c, primary) > 25) ?? bright.find((c) => c !== primary) ?? dark[0] ?? NO_BRAND.colors.accent;
  const palette: string[] = [];
  for (const c of [primary, accent, ...bright, ...dark]) if (palette.length < 8 && (c === primary || contrast(c, "#ffffff") > 1.15) && palette.every((p) => Math.abs(hsl(p).l - hsl(c).l) + gap(p, c) / 180 > 0.08)) palette.push(c);
  const unsaid: BrandPart[] = [...(bright[0] || dark[0] ? [] : ["primary" as const]), ...(bright.some((c) => c !== primary) || dark[0] ? [] : ["accent" as const])];
  return { primary, accent, palette, unsaid };
}

const PLAIN = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-.*|-apple-system|blinkmacsystemfont|segoe ui.*|helvetica.*|arial|times.*|georgia|verdana|tahoma|inherit|initial|unset|apple color emoji|noto color emoji|.*icon.*|.*awesome.*|dashicons|eicons|swiper.*|.*symbols?.*)$/i;
/** The first font of its own in a font-family list. "__Inter_a1b2c3" and "Inter Variable" are Inter. */
export function firstFont(list: string): string | null {
  for (const raw of list.split(",")) {
    const name = raw.trim().replace(/^["']|["']$/g, "").replace(/^__(.+)_[a-f0-9]{6}$/, "$1").replace(/_/g, " ").replace(/[\s-]*(variable|vf|fallback|regular|medium|bold)$/i, "").trim();
    if (name && !PLAIN.test(name) && /^[A-Za-z0-9][A-Za-z0-9 ]{1,59}$/.test(name)) return name;
  }
  return null;
}

/** Heading and body fonts, and the corners of the buttons. Null where the site doesn't say. */
export function pickFonts(css: string, linked: string[] = []) {
  const rules = rulesOf(css);
  const fill = reader(rules);
  const [heads, bodies] = [new Map<string, number>(), new Map<string, number>()];
  const corners: number[] = [];
  for (const { selector, decls } of rules) {
    if (/^@font-face/i.test(selector)) continue;
    for (const [k, v] of decls) {
      if (k === "font-family" || k === "font") {
        const f = firstFont(fill(v).replace(k === "font" ? /^.*?\d[\w.%]*(\/[\w.%]+)?\s+/ : /^$/, ""));
        if (!f) continue;
        const head = /(^|[\s,>.])h[1-3]\b|heading|title|display|hero/i.test(selector);
        const whole = /(^|[\s,])(html|body|:root|p)(?=[\s,:.[]|$)/i.test(selector);
        const m = head ? heads : bodies;
        m.set(f, (m.get(f) ?? 0) + (whole ? 6 : 1));
      } else if (k === "border-radius" && BUTTON.test(selector) && !STOCK_RULE.test(selector)) {
        const px = /^([\d.]+)(px|rem|em)?/.exec(fill(v));
        if (px) corners.push(parseFloat(px[1]!) * (px[2] && px[2] !== "px" ? 16 : 1));
      }
    }
  }
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
  const body = top(bodies) ?? linked[0] ?? top(heads) ?? null;
  corners.sort((a, b) => a - b);
  return { heading: top(heads) ?? linked.find((f) => f !== body) ?? body, body, radius: corners.length ? Math.min(24, Math.round(corners[corners.length >> 1]!)) : null };
}

const href = (v: string | null | undefined, base: string) => {
  try {
    const u = new URL(v ?? "", base);
    return v && /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
};

const SECTION = /^(our |all )?(services|solutions|capabilities|expertise|what we do|how we help)$/i;
const NOT_ONE = /^(all|view|see|learn|read|explore|discover|our|more|get|book|contact|home|about|blog|pricing|case|work|careers?|login|sign|free|why|how|what|who|industries|resources|back|next|menu)\b|[?!]$|@|\d{3}/i;
/** A menu's or heading's words as a service's name, or null when it isn't one. "SEO AUDITS" becomes "SEO Audits". */
function serviceName(text: string | null | undefined): string | null {
  const t = (text ?? "").replace(/\s+/g, " ").replace(/^[\s\d.→›»•+-]+|[\s→›»•+.:-]+$/g, "").trim();
  if (t.length < 3 || t.length > 48 || t.split(" ").length > 6 || NOT_ONE.test(t) || SECTION.test(t)) return null;
  return t === t.toUpperCase() && t.length > 5 ? t.replace(/[A-Z]{2,}/g, (w) => (/^(SEO|PPC|CRO|SEM|SMM|GEO|AEO|AI|UX|UI|PR|B2B|CRM|GA4|API)$/.test(w) ? w : w[0] + w.slice(1).toLowerCase())) : t;
}
/** The services a home page names: pages under /services, what's in its Services menu, else the headings of its services section. */
function pickServices(all: (q: string) => Element[], base: string): string[] {
  const out = new Map<string, string>();
  const add = (n: string | null) => { if (n && !out.has(n.toLowerCase())) out.set(n.toLowerCase(), n); };
  for (const a of all("a[href]")) {
    const u = href(a.getAttribute("href"), base);
    if (u && new URL(u).host.replace(/^www\./, "") === new URL(base).host.replace(/^www\./, "") && /^\/(our-)?(services?|solutions|what-we-do|capabilities)\/[^/]+\/?$/.test(new URL(u).pathname)) add(serviceName((a.querySelector("h2, h3, h4, h5, strong") ?? a).textContent));
  }
  for (const li of all("nav li, header li")) {
    const top = li.querySelector("a, button, span");
    if (top && SECTION.test((top.textContent ?? "").replace(/\s+/g, " ").trim())) for (const a of li.querySelectorAll("ul a")) add(serviceName(a.textContent));
  }
  if (out.size < 2)
    for (const h of all("main h2, body h2")) {
      const box = h.closest("section, article, [class*=section], div");
      if (box && (SECTION.test((h.textContent ?? "").replace(/\s+/g, " ").trim()) || /\bservices?\b/i.test(`${box.id} ${box.getAttribute("class") ?? ""}`))) for (const t of box.querySelectorAll("h3, h4")) add(serviceName(t.textContent));
    }
  return [...out.values()].slice(0, 9);
}

export type Site = { name: string; services: string[]; logos: string[]; svg: string | null; themeColor: string | null; css: string; sheets: string[]; fonts: string[]; about: string };

/** The logo, styles, fonts and words on a home page. Logos come best guess first. */
export function readSite(html: string, base: string): Site {
  const { document } = parseHTML(/<html/i.test(html) ? html : `<html><body>${html}</body></html>`);
  const all = (q: string) => [...document.querySelectorAll(q)] as unknown as Element[];
  const meta = (q: string) => (document.querySelector(q)?.getAttribute("content") ?? "").trim();
  const title = (document.querySelector("title")?.textContent ?? "").trim();
  // "Home | Acme Digital" and "Acme Digital: SEO in Austin" both name the part that's in the address.
  const plain = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
  const host = plain(new URL(base).hostname.replace(/^www\./, "").split(".")[0]!);
  const name = title.split(/\s*(?:[|–—:·]|\s-)\s+/).find((t) => plain(t).length > 2 && (host.includes(plain(t)) || plain(t).includes(host)))?.trim() || meta('meta[property="og:site_name"]') || title;
  const said = (e: Element) => ["class", "id", "alt", "src", "aria-label"].map((a) => e.getAttribute(a) ?? "").join(" ").toLowerCase();
  const inTop = (e: Element) => Boolean(e.closest("header, nav, [class*=header], [class*=navbar], [id*=header], [role=banner]"));
  const isHome = (e: Element) => { const a = e.closest("a")?.getAttribute("href"); const u = a ? href(a, base) : null; return !!u && new URL(u).pathname === "/" && new URL(u).host === new URL(base).host; };
  // Customers' and partners' logos say "logo" too, so being at the top and leading home counts for more.
  const rank = (e: Element) => (inTop(e) ? 4 : 0) + (isHome(e) ? 3 : 0) + (/logo|brand/.test(said(e)) || e.closest("[class*=logo], [id*=logo]") ? 2 : 0) + (name && said(e).includes(name.toLowerCase()) ? 1 : 0);
  const pictures = all("img, svg").map((e) => ({ e, n: rank(e) })).filter((x) => x.n >= 5).sort((a, b) => b.n - a.n);
  const best = pictures[0]?.e;
  const src = (e: Element) => href(["data-src", "data-lazy-src", "src"].map((a) => e.getAttribute(a)).find((s) => s && !s.startsWith("data:")) || e.getAttribute("srcset")?.split(/\s+/)[0], base);
  let svg: string | null = null;
  if (best && best.tagName.toLowerCase() === "svg" && !best.querySelector("use")) {
    const markup = best.outerHTML;
    if (markup.length < 100_000) svg = markup;
  }
  const said_ = all('script[type="application/ld+json"]').map((s) => /"logo"\s*:\s*(?:"([^"]+)"|\{[^}]*?"url"\s*:\s*"([^"]+)")/.exec(s.textContent ?? "")).map((m) => href((m?.[1] ?? m?.[2])?.replace(/\\\//g, "/"), base));
  const icons = all('link[rel~="icon"], link[rel^="apple-touch-icon"]')
    .map((l) => ({ at: href(l.getAttribute("href"), base), size: /svg/.test(l.getAttribute("type") ?? l.getAttribute("href") ?? "") ? 500 : parseInt(l.getAttribute("sizes") ?? "", 10) || (/apple/.test(l.getAttribute("rel") ?? "") ? 180 : 32) }))
    .sort((a, b) => b.size - a.size)
    .map((x) => x.at);
  const logos = [...new Set([...pictures.map((x) => (x.e.tagName.toLowerCase() === "img" ? src(x.e) : null)), ...said_, ...icons].filter((x): x is string => !!x))].slice(0, 5);

  const css = all("style").map((s) => s.textContent ?? "").join("\n").slice(0, 600_000);
  const links = all('link[rel~="stylesheet"], link[as="style"]').map((l) => href(l.getAttribute("href"), base)).filter((x): x is string => !!x);
  const google = [...links, ...all("link[href]").map((l) => href(l.getAttribute("href"), base) ?? "")].filter((l) => /^https:\/\/fonts\.(googleapis|bunny)\.(com|net)\//.test(l));
  const fonts = [...new Set(google.flatMap((l) => new URL(l).searchParams.getAll("family")).flatMap((f) => f.split("|")).map((f) => firstFont(f.split(":")[0]!.replace(/[+-]/g, " "))).filter((f): f is string => !!f))];
  const themeColor = meta('meta[name="theme-color"]') || null;
  const services = pickServices(all, base);
  const about = [title, meta('meta[name="description"]') || meta('meta[property="og:description"]')];
  for (const e of all("script, style, noscript, svg, nav, header, footer, template, form")) e.remove();
  for (const e of all("p, li, div, section, h1, h2, h3, h4, h5, h6, td, br, button")) e.after(" ");
  about.push((document.body?.textContent ?? "").replace(/\s+/g, " ").trim());
  return { name: name.slice(0, 120), services, logos, svg, themeColor, css, sheets: [...new Set(links)].filter((l) => !google.includes(l)).slice(0, 10), fonts, about: [...new Set(about.filter(Boolean))].join("\n").slice(0, 4000) };
}
