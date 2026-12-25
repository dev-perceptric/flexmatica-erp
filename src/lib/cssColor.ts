import { fromHsl } from "./brand.ts";

/** Any CSS color as "#rrggbb", or null. Mostly see-through ones don't count. */
export function toHex(raw: string): string | null {
  const t = raw.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})[0-9a-f]?$/.exec(t);
  if (m) return `#${[...m[1]!].map((x) => x + x).join("")}`;
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(t);
  if (m) return m[2] && parseInt(m[2], 16) < 128 ? null : `#${m[1]}`;
  m = /^(rgb|hsl|oklch)a?\(([^)]+)\)$/.exec(t);
  // Tailwind keeps some colors as the bare numbers of an hsl().
  const bare = /^([\d.]+)(?:deg)?\s+([\d.]+)%\s+([\d.]+)%$/.exec(t);
  const kind = bare ? "hsl" : m?.[1];
  const parts = (bare ? t : (m?.[2] ?? "")).split(/[\s,/]+/).filter(Boolean);
  if (!kind || parts.length < 3) return null;
  const n = parts.map(parseFloat);
  if (n.slice(0, 3).some((x) => !Number.isFinite(x))) return null;
  if (parts[3] && (parts[3].endsWith("%") ? n[3]! / 100 : n[3]!) < 0.5) return null;
  if (kind === "hsl") return fromHsl(((n[0]! % 360) + 360) % 360, n[1]! / 100, n[2]! / 100);
  if (kind === "rgb") return `#${n.slice(0, 3).map((x, i) => Math.round(Math.min(255, parts[i]!.endsWith("%") ? x * 2.55 : x)).toString(16).padStart(2, "0")).join("")}`;
  const [L, C, h] = [parts[0]!.endsWith("%") ? n[0]! / 100 : n[0]!, n[1]!, (n[2]! * Math.PI) / 180];
  const [a, b] = [C * Math.cos(h), C * Math.sin(h)];
  const [l, u, s] = [(L + 0.3963377774 * a + 0.2158037573 * b) ** 3, (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, (L - 0.0894841775 * a - 1.291485548 * b) ** 3];
  const lin = [4.0767416621 * l - 3.3077115913 * u + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * u - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * u + 1.707614701 * s];
  return `#${lin.map((x) => Math.round(255 * Math.min(1, Math.max(0, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055))).toString(16).padStart(2, "0")).join("")}`;
}
