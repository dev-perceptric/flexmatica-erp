import { unzipSync } from "fflate";
import { decodeText } from "./decodeText.ts";
import { readText, sourceOf } from "./moveIn.ts";

// Notion exports a ZIP: a CSV for each table, and a text file for each page in it (docs/logic.md, section 44).

const MOST = 60_000_000;
const text = decodeText;
const base = (path: string) => path.split("/").at(-1)!;
/** "Tasks 1f0e…_all.csv" is "Tasks". */
export const notionName = (file: string) => base(file).replace(/\.(csv|md|zip)$/i, "").replace(/_all$/, "").replace(/\s+[0-9a-f]{32}$/i, "").trim();
const name = (s: string) => s.trim().toLowerCase();
/** The words of a page, without its title and the properties under it, which are columns of the CSV. */
export function pageBody(md: string, columns: Set<string>): string {
  const lines = md.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  if (/^# /.test(lines[0] ?? "")) lines.shift();
  while (lines.length && !lines[0]!.trim()) lines.shift();
  while (columns.has(name(/^([^\n]{1,200}?): /.exec(lines[0] ?? "")?.[1] ?? ""))) lines.shift();
  return lines.join("\n").trim();
}
/** The table with the most tasks in a ZIP, with what its pages say. A name two pages have gets null. `others` are the tables that are left. */
export function readNotionZip(bytes: Uint8Array): { grid: string[][]; file: string; pages: Map<string, string | null>; others: string[] } {
  let room = MOST;
  const files: [string, Uint8Array][] = [];
  const open = (b: Uint8Array, deep: number) => {
    const all = unzipSync(b, { filter: (f) => { const ok = /\.(csv|md|zip)$/i.test(f.name) && !/(^|\/)(__MACOSX|\.)/.test(f.name); if (ok) room -= f.originalSize; if (room < 0) throw new Error("Up to 60 MB in one export"); return ok; } });
    for (const [name, data] of Object.entries(all)) if (/\.zip$/i.test(name)) { if (deep < 2) open(data, deep + 1); } else files.push([name, data]);
  };
  open(bytes, 0);
  const csv = files.filter(([n]) => /\.csv$/i.test(n)), whole = new Set(csv.filter(([n]) => /_all\.csv$/i.test(n)).map(([n]) => notionName(n)));
  // Notion writes a table twice: as it's shown, and with everything in it.
  const tables = csv.filter(([n]) => /_all\.csv$/i.test(n) || !whole.has(notionName(n))).map(([n, b]) => ({ file: notionName(n), grid: readText(text(b)) })).filter((t) => t.grid.length > 1 && sourceOf(t.grid[0]!)).sort((a, b) => b.grid.length - a.grid.length);
  if (!tables.length) throw new Error("No tasks found in this file");
  const pages = new Map<string, string | null>(), columns = new Set(tables.flatMap((t) => t.grid[0]!.map(name)).filter(Boolean));
  // The pages of a table are in a folder with its name. Another table can have a page called the same.
  const all = files.filter(([n]) => /\.md$/i.test(n)), own = all.filter(([n]) => notionName(n.split("/").at(-2) ?? "") === tables[0]!.file);
  for (const [n, b] of own.length ? own : all) { const md = text(b), title = /^\uFEFF?# (.+)/.exec(md)?.[1]?.trim() ?? notionName(n); pages.set(title, pages.has(title) ? null : pageBody(md, columns)); }
  return { ...tables[0]!, pages, others: tables.slice(1).map((t) => t.file) };
}
