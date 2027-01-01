// Errors as people may read them (Nov 2026). Our own short sentences pass; anything only a developer reads (a database
// message, a code, a missing migration, a stack trace) becomes one plain line, and the original goes to the console
// once for whoever runs the app. Every error line and toast in the app goes through this, so no screen shows one raw.

const TECHNICAL = [
  /violates|check constraint|foreign key|duplicate key|null value in|invalid input syntax|syntax error|permission denied for|row-level security|schema cache|could not find the (table|function|column)/i,
  /relation "|column "|function [a-z_]+\(|PGRST\d|JWT|\bSQL\b|supabase|migrations?\/|\.sql\b|Run supabase/i,
  /ECONN|EAI_AGAIN|ETIMEDOUT|fetch failed|failed to fetch|NetworkError|TypeError|ReferenceError|SyntaxError|Unexpected token|is not a function|cannot read propert/i,
  /\bstatus(?: code)? \d{3}\b|\bHTTP \d{3}\b|\berror code\b|\b[a-z]+_[a-z]+_[a-z_]+\b|\{\s*"|"\s*:|<\/?[a-z]+>/i,
];

/** True when a message is for a developer rather than the person using the app. */
export const isTechnical = (m: string) => {
  // Emails, links and {{variables}} people typed never count against a line.
  const t = m.replace(/\S+@\S+|https?:\/\/\S+|\{\{[^}]*\}\}/g, "");
  return m.length > 300 || TECHNICAL.some((re) => re.test(t));
};

/** Database refusals about something the person typed, in words that say what to change. */
const KNOWN: [RegExp, string][] = [
  [/companies_domain_check/, "Website isn't valid"],
  [/companies_domain/, "A client with this website already exists"],
  [/contacts_email/, "A person with this email address already exists"],
];
export const knownError = (m: string) => KNOWN.find(([re]) => re.test(m))?.[1];

const logged = new Set<string>();

/** An error as one short line people can read: theirs when it's plain, else `fallback`. */
export function plainError(e: unknown, fallback = "Something went wrong. Try again."): string {
  const m = (e instanceof Error ? e.message : typeof e === "string" ? e : e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "").trim();
  if (!m) return fallback;
  const known = knownError(m);
  if (known) return known;
  if (isTechnical(m)) {
    if (!logged.has(m)) {
      logged.add(m);
      console.warn(m);
    }
    return fallback;
  }
  return m;
}
