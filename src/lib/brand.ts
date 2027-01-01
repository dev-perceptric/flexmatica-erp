// An agency's brand: the colors, fonts and button corners its clients see on quotes, billing, meetings, emails and PDFs.
// The logo is kept beside it (workspaces.logo). Reading a brand from a website is in brandSite.ts.

/** How proposals and contracts are laid out. All three wear the same colors. */
export const STYLES = [{ value: "modern", label: "Modern" }, { value: "bold", label: "Bold" }, { value: "editorial", label: "Editorial" }] as const;
export type Style = (typeof STYLES)[number]["value"];

export type Brand = {
  site: string;
  colors: { primary: string; accent: string };
  fonts: { heading: string; body: string };
  radius: number;
  /** The logo already spells the agency's name, so the name isn't written beside it. */
  wide: boolean;
  /** Other colors the website uses, to pick from. */
  palette: string[];
  /** What the website says the agency does, for its proposals. */
  about: string;
  style: Style;
};
/** What a client's page needs. The rest stays with the team. */
export type Look = Pick<Brand, "colors" | "fonts" | "radius" | "wide" | "style">;

export const NO_BRAND: Brand = { site: "", colors: { primary: "#333333", accent: "#737373" }, fonts: { heading: "Inter", body: "Inter" }, radius: 8, wide: false, palette: [], about: "", style: "modern" };

export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/.test(v);
const isFont = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9 ]{1,59}$/.test(v);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** A saved brand, made complete. Anything that isn't what it should be becomes the plain one. */
export function readBrand(raw: unknown): Brand {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, Record<string, unknown> & unknown>;
  const d = NO_BRAND;
  return {
    site: text(r.site, 200),
    colors: { primary: isHex(r.colors?.primary) ? r.colors.primary : d.colors.primary, accent: isHex(r.colors?.accent) ? r.colors.accent : d.colors.accent },
    fonts: { heading: isFont(r.fonts?.heading) ? r.fonts.heading : d.fonts.heading, body: isFont(r.fonts?.body) ? r.fonts.body : d.fonts.body },
    radius: typeof r.radius === "number" && r.radius >= 0 && r.radius <= 24 ? Math.round(r.radius as number) : d.radius,
    wide: (r.wide as unknown) === true,
    palette: (Array.isArray(r.palette) ? (r.palette as unknown[]) : []).filter(isHex).slice(0, 8),
    about: text(r.about, 4000),
    style: STYLES.find((s) => s.value === (r.style as unknown))?.value ?? d.style,
  };
}

/** What a website can say about a brand. */
export type BrandPart = "primary" | "accent" | "heading" | "body" | "radius" | "about";
/** The brand read from a website, with what the agency has now wherever the website says nothing. The style is always the agency's own. */
export function keepBrand(now: Brand, found: Brand, unsaid: readonly unknown[]): Brand {
  const from = (p: BrandPart) => (unsaid.includes(p) ? now : found);
  return {
    ...found,
    colors: { primary: from("primary").colors.primary, accent: from("accent").colors.accent },
    palette: from("primary").palette,
    fonts: { heading: from("heading").fonts.heading, body: from("body").fonts.body },
    radius: from("radius").radius,
    about: from("about").about,
    style: now.style,
    wide: now.wide,
  };
}

// Colors ---------------------------------------------------------------------------------------------------------------

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const toHexOf = (rgb: number[]) => `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("")}`;
export function hsl(hex: string) {
  const [r, g, b] = channels(hex);
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const [l, d] = [(max + min) / 2, max - min];
  const h = !d ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
}
export function fromHsl(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return toHexOf([f(0), f(8), f(4)]);
}
/** How bright a color looks, 0 to 1. */
export function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** How readable one color is on another, 1 to 21. Text needs 4.5. */
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Two colors mixed: 0 is all `a`, 1 is all `b`. */
export function mix(a: string, b: string, by: number) {
  const y = channels(b);
  return toHexOf(channels(a).map((c, i) => c + (y[i]! - c) * by));
}
/** White or near-black words, whichever read better on a color. White keeps a slight lead, as on most brands' buttons. */
export const onColor = (hex: string) => (contrast("#ffffff", hex) >= 3 || contrast("#ffffff", hex) >= contrast("#111111", hex) ? "#ffffff" : "#111111");
/** The nearest color to `c` that reads as words on white. */
export function readable(c: string) {
  for (let i = 0; i <= 20; i++) if (contrast(mix(c, "#000000", i / 20), "#ffffff") >= 4.5) return mix(c, "#000000", i / 20);
  return "#000000";
}

const night = (c: string) => mix(c, "#0b0b0e", 0.88);
/** The nearest color to `c` that reads as words on a dark ground. */
function lit(c: string, ground: string) {
  for (let i = 0; i <= 20; i++) if (contrast(mix(c, "#ffffff", i / 20), ground) >= 5.5) return mix(c, "#ffffff", i / 20);
  return "#ffffff";
}

// On a page ------------------------------------------------------------------------------------------------------------

const FALLBACK = '"Inter Variable", "Inter", system-ui, sans-serif';
/** Our in-between weights are Inter's. Another font may only come in the usual ones. */
const USUAL_WEIGHTS = { "--weight-normal": "400", "--weight-medium": "500", "--weight-semibold": "600" };

/** A brand as CSS variables, for components/Branded.tsx. Every value was checked by readBrand. */
export function brandVars(l: Look): Record<string, string> {
  const { primary, accent } = l.colors;
  return {
    "--b-primary": primary,
    "--b-hover": mix(primary, luminance(primary) < 0.06 ? "#ffffff" : "#000000", 0.14),
    "--b-on": onColor(primary),
    "--b-text": readable(primary),
    "--b-soft": mix(primary, "#ffffff", 0.92),
    "--b-accent": accent,
    // For the Bold style: a dark ground with a little of the main color in it, and that color made light enough to read on it.
    "--b-night": night(primary),
    "--b-glow": lit(primary, night(primary)),
    "--b-radius": `${l.radius}px`,
    "--b-head": `"${l.fonts.heading}", ${FALLBACK}`,
    "--b-body": `"${l.fonts.body}", ${FALLBACK}`,
    ...(l.fonts.heading === "Inter" && l.fonts.body === "Inter" ? {} : USUAL_WEIGHTS),
  };
}
/** The fonts a page has to load. Inter is always there. */
export const brandFonts = (l: Look) => [...new Set([l.fonts.heading, l.fonts.body, ...(l.style === "editorial" ? [EDITORIAL] : [])])].filter((f) => f !== "Inter");

/** The serif the Editorial style sets its headings in. */
export const EDITORIAL = "Instrument Serif";

/** Free fonts to choose from. */
export const FONTS = ["Inter", "Archivo", "Bricolage Grotesque", "DM Sans", "DM Serif Display", "Figtree", "Fraunces", "IBM Plex Sans", "Instrument Serif", "Lato", "Libre Baskerville", "Lora", "Manrope", "Merriweather", "Montserrat", "Nunito", "Nunito Sans", "Open Sans", "Outfit", "Playfair Display", "Plus Jakarta Sans", "Poppins", "Raleway", "Roboto", "Rubik", "Sora", "Source Sans 3", "Space Grotesk", "Urbanist", "Work Sans"];
