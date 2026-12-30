"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useState } from "react";
import { fileSize } from "@/lib/projects";
import { CheckSquare, Download, FileIcon, Lock, PageText } from "../Icons";
import { download } from "../screens/fileBits";
import { useApp } from "../ui";
import { useRichPlace } from "./place";

// Files in a text, and links to tasks and pages. The text only holds an id: the title is looked up for whoever reads it, so nobody
// sees the name of something they can't open.

export type RefKind = "task" | "page";
type Title = { title: string; done: boolean };
/** What titles were a moment ago, to draw at once while they're looked up again. */
const known = new Map<string, Title | null>();

// Titles asked for in the same moment go in one question.
const asked = new Map<string, { sb: SupabaseClient; got: Map<string, ((t: Title | null) => void)[]> }>();
function titleOf(sb: SupabaseClient, kind: RefKind, id: string): Promise<Title | null> {
  return new Promise((ok) => {
    let ask = asked.get(kind);
    if (!ask) {
      asked.set(kind, (ask = { sb, got: new Map() }));
      setTimeout(async () => {
        const { got } = asked.get(kind)!;
        asked.delete(kind);
        const ids = [...got.keys()], found = new Map<string, Title>();
        for (let i = 0; i < ids.length; i += 100) {
          const part = ids.slice(i, i + 100);
          if (kind === "task") for (const t of ((await sb.from("tasks").select("id, title, done_at").in("id", part)).data ?? []) as { id: string; title: string; done_at: string | null }[]) found.set(t.id, { title: t.title, done: !!t.done_at });
          else for (const p of ((await sb.from("pages").select("id, title").in("id", part)).data ?? []) as { id: string; title: string }[]) found.set(p.id, { title: p.title || "Untitled", done: false });
        }
        for (const [k, all] of got) { known.set(k, found.get(k) ?? null); for (const f of all) f(found.get(k) ?? null); }
      }, 20);
    }
    ask.got.set(id, [...(ask.got.get(id) ?? []), ok]);
  });
}

const CHIP = "rich-ref";
const icon = (kind: RefKind) => (kind === "task" ? <CheckSquare size={13} /> : <PageText size={13} />);
const Closed = ({ kind }: { kind: RefKind }) => <span className={`${CHIP} text-muted`}><Lock size={12} />{kind === "task" ? "Private task" : "Private page"}</span>;

export function RichRef({ kind, id }: { kind: RefKind; id: string }) {
  const { open } = useRichPlace();
  if (!open) return <Looked kind={kind} id={id} />;
  const p = kind === "page" ? open.page(id) : null;
  return p ? <a href={p.href} className={CHIP}>{icon("page")}{p.title}</a> : <Closed kind={kind} />;
}
function Looked({ kind, id }: { kind: RefKind; id: string }) {
  const { sb } = useApp();
  const [t, setT] = useState<Title | null | undefined>(() => known.get(id));
  useEffect(() => { let live = true; void titleOf(sb, kind, id).then((x) => { if (live) setT(x); }); return () => { live = false; }; }, [sb, kind, id]);
  if (t === null) return <Closed kind={kind} />;
  return <Link href={kind === "task" ? `/tasks/${id}` : `/wiki/${id}`} draggable={false} className={`${CHIP} ${t?.done ? "line-through opacity-70" : ""}`}>{icon(kind)}{t?.title ?? "…"}</Link>;
}

const BOX = "flex w-full items-center gap-2 rounded-md border border-line bg-panel px-3 py-2 text-left text-[13px] no-underline hover:bg-hover";
export function RichFile({ file, name, size }: { file: string; name: string; size: number }) {
  const { open } = useRichPlace();
  const inside = <><FileIcon size={14} className="shrink-0 text-faint" /><span className="min-w-0 flex-1 wrap-anywhere text-ink">{name}</span><span className="shrink-0 text-[12px] text-muted">{fileSize(size)}</span><Download size={13} className="shrink-0 text-faint" /></>;
  return open ? <a href={open.file(file)} download={name} className={BOX}>{inside}</a> : <Fetched file={file} name={name}>{inside}</Fetched>;
}
function Fetched({ file, name, children }: { file: string; name: string; children: React.ReactNode }) {
  const { sb } = useApp();
  const { files } = useRichPlace();
  return <button type="button" aria-label={`Download ${name}`} contentEditable={false} onClick={() => void download(sb, files, { id: file, name })} className={BOX}>{children}</button>;
}
