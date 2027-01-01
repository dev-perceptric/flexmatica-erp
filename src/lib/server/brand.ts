import "server-only";
import { NO_BRAND, readBrand, type Brand, type BrandPart } from "@/lib/brand";
import { pickColors, pickFonts, readSite } from "@/lib/brandSite";
import { Refused } from "./db";
import { getSite } from "./fetchSite";
import { hasFont } from "./fonts";

/** A brand found on a website. The logo comes as it was found; the browser turns it into the PNG we keep. */
export type Found = { brand: Brand; logo: string | null; name: string; services: string[]; missing: string[]; /** What the website says nothing about, so what the agency has stays. */ unsaid: BrandPart[] };

const PICTURE = /^image\/(png|jpe?g|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon|avif)$/;
const dataUrl = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString("base64")}`;

/** A drawing with a size, so it can be turned into a picture, and black where the site's own styles set the color. */
function drawing(svg: string) {
  const open = /<svg\b[^>]*>/i.exec(svg)?.[0];
  if (!open) return null;
  const num = (a: string) => parseFloat(new RegExp(`\\s${a}=["']([\\d.]+)(px)?["']`, "i").exec(open)?.[1] ?? "");
  const box = /viewBox=["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(open);
  const [w, h] = [box ? parseFloat(box[1]!) : num("width"), box ? parseFloat(box[2]!) : num("height")];
  if (!(w > 0 && h > 0)) return null;
  const scale = Math.min(960 / w, 320 / h);
  const sized = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * scale)}" height="${Math.round(h * scale)}"${box ? "" : ` viewBox="0 0 ${w} ${h}"`}${open.slice(4).replace(/\s(width|height|xmlns|style|class)=("[^"]*"|'[^']*')/gi, "")}`;
  return dataUrl("image/svg+xml", Buffer.from(svg.slice(svg.indexOf(open)).replace(open, sized)));
}

async function logoOf(svg: string | null, addresses: string[]): Promise<string | null> {
  const own = svg ? drawing(svg) : null;
  if (own) return own;
  for (const a of addresses) {
    const got = await getSite(a, { accept: "image/*", max: 1 << 20, ms: 6000 }).catch(() => null);
    if (!got) continue;
    if (got.type === "image/svg+xml" || /\.svg($|\?)/i.test(got.url)) {
      const d = drawing(got.text());
      if (d) return d;
    } else if (PICTURE.test(got.type)) return dataUrl(got.type, got.bytes);
  }
  return null;
}

/** "acme.com" or "https://www.acme.com/about" as its home page. */
function homeOf(typed: string): string {
  try {
    const u = new URL(/^https?:\/\//i.test(typed.trim()) ? typed.trim() : `https://${typed.trim()}`);
    if (u.hostname.includes(".")) return `${u.protocol}//${u.host}/`;
  } catch {}
  throw new Refused("Please enter a website such as youragency.com");
}

export async function findBrand(typed: string): Promise<Found> {
  const home = homeOf(typed);
  const host = new URL(home).hostname.replace(/^www\./, "");
  const page = await getSite(home).catch(() => (host === new URL(home).hostname ? getSite(home.replace("://", "://www.")) : Promise.reject(new Error("closed")))).catch(() => null);
  if (!page) throw new Refused(`${host} could not be read. Please add the brand by hand.`);
  const site = readSite(page.text(), page.url);
  const [logo, ...sheets] = await Promise.all([logoOf(site.svg, site.logos), ...site.sheets.map((s) => getSite(s, { accept: "text/css,*/*;q=0.1", max: 2 << 20, ms: 8000 }).then((r) => r.text()).catch(() => ""))]);
  const css = [site.css, ...sheets].join("\n");
  const colors = pickColors(css, site.themeColor);
  const f = pickFonts(css, site.fonts);
  const names = [...new Set([f.heading, f.body].filter((x): x is string => !!x))];
  const free = new Map(await Promise.all(names.map(async (n) => [n, await hasFont(n)] as const)));
  const font = (n: string | null) => (n && free.get(n) ? n : null);
  const body = font(f.body) ?? NO_BRAND.fonts.body;
  return {
    brand: readBrand({ site: host, colors, palette: colors.palette, fonts: { heading: font(f.heading) ?? body, body }, radius: f.radius ?? NO_BRAND.radius, about: site.about }),
    logo,
    name: site.name,
    services: site.services,
    missing: names.filter((n) => !free.get(n)),
    unsaid: [...colors.unsaid, ...(f.heading ? [] : ["heading" as const]), ...(f.body ? [] : ["body" as const]), ...(f.radius === null ? ["radius" as const] : []), ...(site.about ? [] : ["about" as const])],
  };
}
