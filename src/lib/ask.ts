// What the AI chat sends to the screen (docs/logic.md, section 46).

export type Line = { what: string; was: unknown; now: unknown };
/** One task in a change: what it's called, and what would be different. */
export type Say = { id: string | null; title: string; lines?: Line[]; text?: string };
export type PlanKind = "create" | "change" | "comment";
export type Waits = { kind: PlanKind; say: Say[] };
export type Shown =
  | { who: "you"; text: string }
  | { who: "ai"; text: string; looked?: string[] }
  | { who: "plan"; kind: PlanKind; say: Say[]; /** Which change a yes is to. */ call?: string; state: "waits" | "done" | "no" | "failed"; error?: string; ids?: string[] };
export type AskNews = { t: "start"; chat: string } | { t: "look"; what: string } | { t: "text"; text: string } | { t: "done"; shown: Shown[] } | { t: "end"; shown: Shown[]; waits: boolean } | { t: "failed"; error: string; shown: Shown[] } | { t: "wait" };

/** A piece of an answer: plain words, bold words, or a link inside the app. Other links stay words, so an answer can't lead anyone away. */
export type Piece = { text: string; bold?: boolean; to?: string };
export function pieces(line: string, home: string): Piece[] {
  const out: Piece[] = [], re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (const m of line.matchAll(re)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index) });
    if (m[1]) out.push(...pieces(m[1], home).map((p) => ({ ...p, bold: true })));
    else { const to = inside(m[3]!, home); out.push(to ? { text: m[2]!, to } : { text: m[2]! }); }
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out;
}
function inside(url: string, home: string): string | null {
  try { const u = new URL(url, home); return u.origin === new URL(home).origin && /^https?:$/.test(u.protocol) && !u.pathname.startsWith("/api/") && !/^\/[/\\]/.test(u.pathname) ? u.pathname + u.search : null; } catch { return null; }
}
export type Block = { kind: "text" | "head" | "item"; line: string; mark?: string } | { kind: "table"; rows: string[][] };
/** The few marks an answer uses: headings, lists and tables. */
export function blocks(text: string): Block[] {
  const out: Block[] = [];
  let open = false;
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (/^\|.*\|$/.test(l)) {
      if (/^\|[\s:|-]+\|$/.test(l)) continue;
      const row = l.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|")), last = out.at(-1);
      if (open && last?.kind === "table") last.rows.push(row); else out.push({ kind: "table", rows: [row] });
      open = true;
      continue;
    }
    open = false;
    if (!l) continue;
    const head = /^#{1,6}\s+(.*)$/.exec(l), item = /^([-*•]|\d{1,3}[.)])\s+(.*)$/.exec(l);
    out.push(head ? { kind: "head", line: head[1]! } : item ? { kind: "item", line: item[2]!, mark: /\d/.test(item[1]!) ? item[1]! : "•" } : { kind: "text", line: l });
  }
  return out;
}
