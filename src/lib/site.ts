// How a client's website is written down. The database does the same to every way in (clean_site in db/058_client_care.sql). Pure, so it's tested.

const NONE = /^(n\.?\/?a\.?|none|no|nil|null|tbd|tba|unknown|no website|x|[-–—?.]+)$/i;
/** Sites many businesses have a page on. Their address alone says nothing, so the page is kept with it. */
const SHARED = /^((m|mobile|web|business|[a-z]{2})\.)?(facebook\.com|fb\.com|instagram\.com|linkedin\.com|twitter\.com|x\.com|tiktok\.com|youtube\.com|pinterest\.com|linktr\.ee|yelp\.com|etsy\.com|sites\.google\.com|threads\.com|threads\.net|snapchat\.com|behance\.net|dribbble\.com|tripadvisor\.com|houzz\.com|nextdoor\.com|upwork\.com|fiverr\.com|github\.com|medium\.com)$/;
const PAGE = /^\/profile\.php\?id=\d+/;

/** "https://www.Example.com/about" as "example.com". Null for "n/a" and the like, undefined when it isn't a website. */
export function cleanSite(text: string): string | null | undefined {
  const t = text.trim();
  if (!t || NONE.test(t)) return null;
  const bare = t.replace(/^[a-z]+:\/\//i, "");
  const typed = bare.replace(/[/?#].*$/s, "");
  let host = typed.toLowerCase().replace(/^www\./, "").replace(/\.?(:\d+)?$/, "");
  if (!/^[^\s@,;:/]+\.(xn--[a-z0-9-]+|[^\s\d@,;:./!-]{2,})$/.test(host)) return undefined;
  // Letters beyond a to z, the way browsers write them.
  try {
    host = new URL(`https://${host}`).hostname;
  } catch {
    return undefined;
  }
  if (!SHARED.test(host)) return host;
  const path = bare.slice(typed.length).replace(/#.*$/s, "");
  return host + (PAGE.exec(path)?.[0] ?? path.replace(/\?.*$/s, "")).replace(/\/+$/, "");
}

/** Where a saved website opens. Ones from before websites were cleaned can have "https://" in them already. */
export const siteLink = (site: string) => (/^https?:\/\//i.test(site) ? site : `https://${site}`);
