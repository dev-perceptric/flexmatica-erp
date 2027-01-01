// Which letters a PDF can't show. The signed copy is a PDF, so an agency hears of them before it sends, and a signer before
// signing. The fonts are in lib/pdfFonts.ts. No imports, so tests load it directly.

const PRINTS = ["Latin", "Greek", "Cyrillic", "Hebrew", "Arabic", "Devanagari", "Han", "Hiragana", "Katakana", "Hangul", "Bopomofo", "Common", "Inherited"];
const KNOWN = new RegExp(`[${PRINTS.map((s) => `\\p{Script=${s}}`).join("")}\\s\\p{Cc}\\p{Cs}\\p{Cn}\\p{Co}]`, "u");
const NAMES = ["Thai", "Bengali", "Tamil", "Telugu", "Gujarati", "Gurmukhi", "Kannada", "Malayalam", "Sinhala", "Armenian", "Georgian", "Khmer", "Lao", "Myanmar", "Ethiopic", "Tibetan", "Mongolian"];
const WHICH = NAMES.map((name) => [name, new RegExp(`\\p{Script=${name}}`, "u")] as const);

/** The alphabets in these texts that a PDF shows as boxes, by name: "Thai and Tamil". Null when everything prints. */
export function unprintable(...texts: (string | null | undefined)[]): string | null {
  const found = new Set<string>();
  for (const c of new Set(texts.join(" "))) if (!KNOWN.test(c)) found.add(WHICH.find(([, re]) => re.test(c))?.[0] ?? "Some");
  const all = [...found].sort((a, b) => Number(a === "Some") - Number(b === "Some"));
  return all.length ? new Intl.ListFormat("en").format(all.map((n) => (n === "Some" && all.length > 1 ? "other" : n))) : null;
}
