// The one place that reads a number a person typed or pasted, so "1.200,50" and "2.5k" mean the same on every screen. Pure, so it's tested.

const MARKS = /[$€£¥₩₹₽₺₴₦₱฿₫₪¢]|(?<!\p{L})(?:usd|eur|gbp|cad|aud|nzd|chf|sek|nok|dkk|pln|czk|huf|ron|jpy|inr|sgd|hkd|zar|brl|mxn|aed|ils|try|uah|us|ca|au|zł|kr|kč|ft|lei|fr)(?!\p{L})\.?/giu;
const TIMES: Record<string, number> = { k: 1e3, m: 1e6, mio: 1e6, mln: 1e6, bn: 1e9 };

/**
 * A number in the formats people use: "1,800.00", "1.800,00 €", "1 800,5", "1'800", "2.5k", "(500)". Null when it isn't clearly
 * one number, so a screen can say so and keep what was there. With `money`, "1.500" is fifteen hundred, as prices are written;
 * without it, it's one and a half.
 */
export function readNumber(text: string, { money = false }: { money?: boolean } = {}): number | null {
  let s = text.normalize("NFKC").replace(/[\u2212\u2013]/g, "-").trim();
  const owed = /^\((.*)\)$/.exec(s);
  if (owed) s = owed[1]!;
  s = s.replace(/(\d)\s*(k|m|mio|mln|bn)\.?(?=$|[\s$€£])/iu, "$1 *$2 ").replace(MARKS, " ").trim();
  const times = /\*(\w+)/.exec(s)?.[1]?.toLowerCase();
  s = s.replace(/\*\w+/, "").trim();
  // "50.-" is fifty and no cents.
  s = s.replace(/[.,]-$/, "");
  const minus = /^-|-$/.test(s);
  s = s.replace(/^[-+]\s*|\s*-$/g, "");
  // Spaces and apostrophes only ever group thousands.
  if (/[\s'’]/.test(s)) {
    if (!/^\d{1,3}(?:[\s'’]\d{3})+(?:[.,]\d+)?$/.test(s)) return null;
    s = s.replace(/[\s'’]/g, "");
    if (/,/.test(s)) s = s.replace(",", ".");
  }
  s = s.replace(/[.,]$/, "");
  if (!/^(?:\d[\d.,]*|[.,]\d+)$/.test(s)) return null;
  const dots = s.split(".").length - 1;
  const commas = s.split(",").length - 1;
  const grouped = (mark: string, rest = "") => new RegExp(`^[1-9]\\d{0,2}(?:\\${mark}\\d{3})+${rest}$`).test(s);
  if (dots && commas) {
    const comma = s.lastIndexOf(",") > s.lastIndexOf(".");
    if (!(comma ? grouped(".", ",\\d+") : grouped(",", "\\.\\d+")) && !/^[1-9]\d?(?:,\d{2})*,\d{3}\.\d+$/.test(s)) return null;
    s = comma ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (commas) {
    if (grouped(",") || /^[1-9]\d?(?:,\d{2})+,\d{3}$/.test(s)) s = s.replace(/,/g, "");
    else if (commas === 1) s = s.replace(",", ".");
    else return null;
  } else if (dots > 1 || (money && grouped("."))) {
    if (!grouped(".")) return null;
    s = s.replace(/\./g, "");
  }
  const n = Number((Number(s) * (times ? TIMES[times]! : 1)).toPrecision(15));
  return Number.isFinite(n) ? (owed || minus ? -n || 0 : n) : null;
}
