"use client";

import Link from "next/link";
import { PageText, Printer } from "../Icons";
import { Printed } from "../Printed";
import { RichPlaced, type RichPlace } from "../rich/place";
import { RichView } from "../rich/View";
import { Button, Empty } from "../ui";
import { fmtDay } from "@/lib/format";
import type { OpenPage } from "@/lib/server/pages";

/** A page for anyone with its link, with the pages inside it. It can only be read. */
export function PublicPage({ token, p }: { token: string; p: OpenPage | null }) {
  if (!p) return <main className="min-h-dvh bg-panel"><Empty figure="padlock" title="This page isn't available">Please ask the agency for a new link.</Empty></main>;
  const to = (id: string) => `/w/${token}/${id}`, name = (t: string) => t || "Untitled";
  const place: RichPlace = { files: "page_files", open: { file: (f) => `/api/pages/file/${token}/${p.id}/${f}`, page: (id) => { const x = p.tree.find((t) => t.id === id); return x ? { title: name(x.title), href: to(id) } : null; } } };
  const rows: { id: string; title: string; depth: number }[] = [];
  const walk = (up: string | null, depth: number) => { for (const t of p.tree) if (t.parent === up) { rows.push({ id: t.id, title: name(t.title), depth }); walk(t.id, depth + 1); } };
  walk(null, 0);
  const text = <><h1 className="brand-head text-[28px] leading-tight font-semibold wrap-anywhere">{name(p.title)}</h1><p className="mt-1 mb-6 text-[13px] text-muted">{p.agency}, edited {fmtDay(p.edited.slice(0, 10), { year: true })}</p><RichPlaced value={place}><RichView className="rich-page" doc={p.doc} team={[]} /></RichPlaced></>;
  return (
    <main className="h-dvh overflow-y-auto overscroll-contain bg-panel">
      <div className={`mx-auto grid w-full gap-8 px-4 py-8 sm:px-8 sm:py-12 ${rows.length > 1 ? "max-w-[1080px] lg:grid-cols-[220px_minmax(0,1fr)]" : "max-w-[780px]"}`}>
        {rows.length > 1 ? (
          <nav aria-label="Pages" className="text-[13px] max-lg:border-b max-lg:border-line max-lg:pb-4">
            <ul>{rows.map((r) => <li key={r.id}><Link prefetch={false} href={to(r.id)} aria-current={r.id === p.id ? "page" : undefined} style={{ paddingLeft: 8 + Math.min(r.depth, 6) * 14 }} className={`flex min-h-8 items-center gap-2 rounded-md py-1 pr-2 hover:bg-hover ${r.id === p.id ? "bg-pressed font-medium" : ""}`}><PageText size={14} className="shrink-0 text-faint" /><span className="min-w-0 wrap-anywhere">{r.title}</span></Link></li>)}</ul>
          </nav>
        ) : null}
        <article className="min-w-0">
          <div className="float-right ml-3"><Button variant="ghost" onClick={() => window.print()}><Printer size={14} /> Save as PDF</Button></div>
          {text}
          {p.doc ? null : <p className="text-[13px] text-muted">This page is empty.</p>}
        </article>
      </div>
      <Printed>{() => <article>{text}</article>}</Printed>
    </main>
  );
}
