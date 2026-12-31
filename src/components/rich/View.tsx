"use client";

import { Fragment } from "react";
import { linkTo, plainDoc, type Doc, type Rich } from "@/lib/rich";
import type { Mate } from "@/lib/projects";
import { cellLook, colsIn, columnsOf } from "@/lib/tables";
import { RichFile, RichRef } from "./Links";
import { RichPicture } from "./Picture";

/** Formatted text as people read it. Built from known parts only, never from HTML. */
export function RichView({ doc, text = "", team, className = "" }: { doc: Doc | null; /** What there is when it was never formatted. */ text?: string; team: Mate[]; className?: string }) {
  const d = doc ?? plainDoc(text);
  return d ? <div className={`rich ${className}`}>{d.content?.map((n, i) => <Node key={i} n={n} team={team} />)}</div> : null;
}

/** A table, with what its header says each column holds. */
function Table({ n, team }: { n: Rich; team: Mate[] }) {
  const cols = colsIn(n), at = columnsOf(n);
  return <div className="tableWrapper"><table><tbody>{n.content?.map((r, y) => <tr key={y}>{r.content?.map((c, x) => <Cell key={x} n={c} team={team} look={y ? cellLook(cols[at[y]![x]!], c) : {}} />)}</tr>)}</tbody></table></div>;
}
function Cell({ n, team, look }: { n: Rich; team: Mate[]; look: Record<string, string> }) {
  const T = n.type === "tableHeader" ? "th" : "td";
  return <T {...look} colSpan={Number(n.attrs?.colspan) || 1} rowSpan={Number(n.attrs?.rowspan) || 1}>{n.content?.map((c, i) => <Node key={i} n={c} team={team} />)}</T>;
}

function Node({ n, team }: { n: Rich; team: Mate[] }): React.ReactNode {
  const kids = n.content?.map((c, i) => <Node key={i} n={c} team={team} />);
  switch (n.type) {
    case "text":
      return (n.marks ?? []).reduce<React.ReactNode>((inner, m) => {
        if (m.type === "bold") return <strong>{inner}</strong>;
        if (m.type === "italic") return <em>{inner}</em>;
        if (m.type === "strike") return <s>{inner}</s>;
        if (m.type === "underline") return <u>{inner}</u>;
        if (m.type === "code") return <code>{inner}</code>;
        if (m.type === "comment") return <span data-comment={String(m.attrs?.id ?? "")}>{inner}</span>;
        const href = m.type === "link" ? linkTo(String(m.attrs?.href ?? "")) : null;
        return href ? <a href={href} target="_blank" rel="noopener noreferrer nofollow">{inner}</a> : inner;
      }, n.text);
    case "paragraph": return <p>{kids ?? <br />}</p>;
    case "heading": { const H = `h${Math.min(3, Math.max(1, Number(n.attrs?.level) || 3))}` as "h1" | "h2" | "h3"; return <H>{kids}</H>; }
    case "bulletList": return <ul>{kids}</ul>;
    case "orderedList": return <ol start={Number(n.attrs?.start) || 1}>{kids}</ol>;
    case "listItem": return <li>{kids}</li>;
    case "taskList": return <ul data-type="taskList">{kids}</ul>;
    case "taskItem": return <li data-checked={n.attrs?.checked === true}><label><input type="checkbox" checked={n.attrs?.checked === true} readOnly disabled aria-label="Done" /></label><div>{kids}</div></li>;
    case "blockquote": return <blockquote>{kids}</blockquote>;
    case "codeBlock": return <pre><code>{kids}</code></pre>;
    case "horizontalRule": return <hr />;
    case "hardBreak": return <br />;
    case "table": return <Table n={n} team={team} />;
    case "picture": return typeof n.attrs?.file === "string" ? <RichPicture file={n.attrs.file} alt={String(n.attrs.alt ?? "")} /> : null;
    case "callout": return <div data-callout={String(n.attrs?.tone ?? "gray")}>{kids}</div>;
    case "ref": return typeof n.attrs?.id === "string" ? <RichRef kind={n.attrs.kind === "page" ? "page" : "task"} id={n.attrs.id} /> : null;
    case "file": return typeof n.attrs?.file === "string" ? <RichFile file={n.attrs.file} name={String(n.attrs.name ?? "File")} size={Number(n.attrs.size) || 0} /> : null;
    // The name they have on the team now, whatever was written then.
    case "mention": return <span className="mention">@{team.find((m) => m.value === n.attrs?.id)?.label ?? String(n.attrs?.label ?? "")}</span>;
    default: return kids ? <Fragment>{kids}</Fragment> : null;
  }
}
