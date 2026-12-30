// A formatted text as Markdown, to take somewhere else. Pure, for the app and the tests.
import type { Doc, Rich } from "./rich.ts";

export type Names = { /** The title of a linked task or page, or null when it isn't open to whoever exports. */ ref?: (kind: string, id: string) => string | null; person?: (id: string) => string | null };

const plain = (t: string) => t.replace(/([\\`*_[\]<>])/g, "\\$1").replace(/^(\s*)(#{1,6}\s|[-+]\s)/gm, "$1\\$2").replace(/^(\s*\d+)([.)]\s)/gm, "$1\\$2").replace(/^(\s*)(-(?:\s*-){2,}\s*|=+\s*)$/gm, "$1\\$2");
// A comment isn't formatting, and without it the words around it are one piece again.
const joined = (all: Rich[]): Rich[] => all.reduce<Rich[]>((out, c) => {
  const marks = (c.marks ?? []).filter((m) => m.type !== "comment"), last = out.at(-1);
  if (c.type === "text" && last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) out[out.length - 1] = { ...last, text: `${last.text}${c.text}` };
  else out.push(c.type === "text" ? { ...c, marks } : c);
  return out;
}, []);
const inline = (n: Rich, names: Names): string => joined(n.content ?? []).map((c, i, all) => {
  if (c.type === "hardBreak") return "\\\n";
  if (c.type === "mention") return `@${names.person?.(String(c.attrs?.id)) ?? String(c.attrs?.label ?? "")}`;
  if (c.type === "ref") return names.ref?.(String(c.attrs?.kind), String(c.attrs?.id)) ?? (c.attrs?.kind === "task" ? "Private task" : "Private page");
  if (c.type !== "text" || !c.text) return "";
  const marks = c.marks ?? [], has = (t: string) => marks.some((m) => m.type === t);
  // Spaces inside the stars wouldn't count as formatting.
  const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(c.text)!;
  if (!middle) return c.text;
  // Longer than any run of backticks in the code itself.
  const ticks = "`".repeat(Math.max(0, ...[...middle.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  let out = has("code") ? `${ticks}${ticks.length > 1 ? ` ${middle} ` : middle}${ticks}` : i && all[i - 1]!.type !== "hardBreak" ? plain(middle).replace(/^\\(?==|--)/, "").replace(/^\\(?=[#\-+])/, "").replace(/^(\d+)\\(?=[.)])/, "$1") : plain(middle);
  if (has("bold")) out = `**${out}**`;
  if (has("italic")) out = `*${out}*`;
  if (has("strike")) out = `~~${out}~~`;
  const link = marks.find((m) => m.type === "link");
  if (link) out = `[${out}](<${String(link.attrs?.href ?? "").replace(/[<>]/g, "")}>)`;
  return `${before}${out}${after}`;
}).join("");
const indent = (text: string, by: string) => text.split("\n").map((l, i) => (i && l ? by + l : l)).join("\n");

function block(n: Rich, names: Names): string {
  const kids = () => blocks(n.content, names).join("\n\n");
  const item = (c: Rich, mark: string) => mark + indent((c.content ?? []).map((x, i) => { const out = block(x, names); return out && i ? (/List$/.test(x.type) ? "\n" : "\n\n") + out : out; }).join(""), " ".repeat(mark.startsWith("- [") ? 2 : mark.length));
  switch (n.type) {
    case "paragraph": return inline(n, names);
    case "heading": return `${"#".repeat(Number(n.attrs?.level) || 1)} ${inline(n, names)}`;
    case "bulletList": return (n.content ?? []).map((c) => item(c, "- ")).join("\n");
    case "orderedList": return (n.content ?? []).map((c, i) => item(c, `${(Number(n.attrs?.start) || 1) + i}. `)).join("\n");
    case "taskList": return (n.content ?? []).map((c) => item(c, `- [${c.attrs?.checked === true ? "x" : " "}] `)).join("\n");
    case "blockquote": case "callout": return kids().split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
    case "codeBlock": { const text = (n.content ?? []).map((c) => c.text ?? "").join(""), fence = "`".repeat(Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length)) + 1); return `${fence}\n${text}\n${fence}`; }
    case "horizontalRule": return "---";
    case "picture": return `![${plain(String(n.attrs?.alt || "Picture"))}]()`;
    case "file": return `[File: ${plain(String(n.attrs?.name ?? ""))}]`;
    case "table": {
      const rows = (n.content ?? []).map((r) => (r.content ?? []).flatMap((c) => [(c.content ?? []).map((x) => block(x, names)).join("<br>").replace(/\\?\n+/g, "<br>").replace(/\|/g, "\\|"), ...Array.from({ length: (Number(c.attrs?.colspan) || 1) - 1 }, () => "")]));
      const wide = Math.max(1, ...rows.map((r) => r.length)), line = (r: string[]) => `| ${Array.from({ length: wide }, (_, i) => r[i] ?? "").join(" | ")} |`;
      return [line(rows[0] ?? []), `|${" --- |".repeat(wide)}`, ...rows.slice(1).map(line)].join("\n");
    }
    default: return kids();
  }
}
// An empty line in the page is no line here.
const blocks = (all: Rich[] | undefined, names: Names) => (all ?? []).map((n) => block(n, names)).filter((x) => x.trim());
export function toMarkdown(doc: Doc | null, names: Names = {}): string {
  return blocks(doc?.content, names).join("\n\n").trim();
}
/** Pages one after the other, each under its title. Those inside another come after it. */
export const pagesToMarkdown = (pages: { title: string; doc: Doc | null }[], names: Names = {}) => pages.map((p) => `# ${plain(p.title || "Untitled")}\n\n${toMarkdown(p.doc, names)}`.trim()).join("\n\n") + "\n";
