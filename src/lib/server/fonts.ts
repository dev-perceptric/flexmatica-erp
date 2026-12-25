import "server-only";

// A brand's fonts come from Google Fonts through this server, so a client's browser never talks to Google.

const WEEK = 7 * 24 * 3600;
// Google sends the small modern files only to a browser it knows.
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const FILE = /^https:\/\/fonts\.gstatic\.com\/(s\/[a-z0-9]+\/v\d+\/[\w.-]+\.woff2)$/;
export const FONT = /^[A-Za-z0-9][A-Za-z0-9 ]{1,59}$/;
export const FONT_FILE = /^s\/[a-z0-9]+\/v\d+\/[\w.-]+\.woff2$/;

/** The rules that load one font, pointing at our own copies. Null when Google doesn't have it. */
export async function fontCss(name: string): Promise<string | null> {
  if (!FONT.test(name) || name === "Inter") return null;
  // One weight range when the font has it, else its regular and bold files.
  for (const weights of [":wght@400..700", ":wght@400;700", ""]) {
    const res = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(name)}${weights}&display=swap`, { headers: { "user-agent": BROWSER }, signal: AbortSignal.timeout(6000), next: { revalidate: WEEK } }).catch(() => null);
    if (!res) return null;
    if (!res.ok) continue;
    return (await res.text()).replace(/url\(([^)]+)\)/g, (_, at: string) => `url(/font/${FILE.exec(at)?.[1] ?? "none"})`);
  }
  return null;
}
export const hasFont = async (name: string) => name === "Inter" || (await fontCss(name)) !== null;
export const fontFile = (path: string) => fetch(`https://fonts.gstatic.com/${path}`, { signal: AbortSignal.timeout(8000), next: { revalidate: WEEK } }).catch(() => null);
