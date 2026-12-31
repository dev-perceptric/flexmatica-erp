// What GitHub tells us about a pull request, and which tasks it names (docs/logic.md, section 47). Pure, for tests.

export type PullState = "draft" | "open" | "merged" | "closed";
export const PULL: Record<PullState, { label: string; tone: "gray" | "green" | "violet" | "red" }> = { draft: { label: "Draft", tone: "gray" }, open: { label: "Open", tone: "green" }, merged: { label: "Merged", tone: "violet" }, closed: { label: "Closed", tone: "red" } };
/** `moves`: only shown on the task when false, and never sets off an automation. */
export type Named = { code: string; moves: boolean };
export type Pull = { repo_id: number; repo: string; number: number; title: string; url: string; state: PullState; author: string; at: string; tasks: Named[] };

const CODE = "[A-Z][A-Z0-9]{1,9}-[0-9]{1,9}";
const MOST = 20;
/** The tasks a pull request is about. In its title and branch a code is enough. In its text the code only shows the pull request on
 *  the task, unless a word like "Closes" is right before it. */
export function namedIn(title: string, branch: string, body: string): Named[] {
  const out = new Map<string, boolean>();
  const add = (code: string, moves: boolean) => { if (out.has(code) || out.size < MOST) out.set(code, moves || out.get(code) === true); };
  for (const m of title.matchAll(new RegExp(`(?<![A-Za-z0-9])${CODE}(?![A-Za-z0-9])`, "g"))) add(m[0], true);
  for (const m of branch.toUpperCase().matchAll(new RegExp(`(?<![A-Z0-9])${CODE}(?![A-Z0-9])`, "g"))) add(m[0], true);
  // Notes a template leaves behind aren't part of the text.
  const text = body.replace(/<!--[\s\S]*?(-->|$)/g, " ").slice(0, 70_000);
  for (const m of text.matchAll(new RegExp(`(?:\\b(clos(?:e[sd]?|ing)|fix(?:e[sd]|ing)?|resolv(?:e[sd]?|ing))\\b:?\\s+)?\\[?(?<![A-Za-z0-9])(${CODE})(?![A-Za-z0-9])`, "gi"))) if (m[2] === m[2]!.toUpperCase()) add(m[2]!, !!m[1]);
  return [...out].map(([code, moves]) => ({ code, moves }));
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const str = (v: unknown, most: number) => (typeof v === "string" ? v.slice(0, most) : "");
/** The pull request in GitHub's message, or null when there's nothing to do with it. */
export function pullIn(raw: unknown): Pull | null {
  const e = obj(raw), p = obj(e.pull_request), repo = obj(e.repository), head = obj(p.head), base = obj(p.base);
  const url = str(p.html_url, 500), at = str(p.updated_at, 40);
  if (typeof p.number !== "number" || typeof repo.id !== "number" || !/^https:\/\/[^\s<>"]+$/.test(url) || !Number.isFinite(Date.parse(at))) return null;
  const merged = p.merged === true || typeof p.merged_at === "string";
  // Anyone can send a pull request to a public repository. One from outside counts once someone of the repository merged it.
  const outside = repo.private !== true && obj(head.repo).id !== obj(base.repo).id;
  if (outside && !merged) return null;
  return {
    repo_id: repo.id, repo: str(repo.full_name, 200), number: p.number, title: str(p.title, 300), url, author: str(obj(p.user).login, 100), at,
    state: merged ? "merged" : p.state === "closed" ? "closed" : p.draft === true ? "draft" : "open",
    tasks: namedIn(str(p.title, 1000), str(head.ref, 300), str(p.body, 200_000)),
  };
}
