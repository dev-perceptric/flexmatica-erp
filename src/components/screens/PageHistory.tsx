"use client";

import { useState } from "react";
import { RichPlaced } from "../rich/place";
import { RichView } from "../rich/View";
import { Modal } from "../Overlay";
import { Avatar, Button, ErrorNote, Loading, must, Notice, Switch, timeAgo, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import type { Mate } from "@/lib/projects";
import { pageTitle } from "@/lib/pages";
import { plainError } from "@/lib/retry";
import { changesIn, type Doc } from "@/lib/rich";
import { nameIn } from "./taskBits";

type Row = { id: number; author_id: string | null; title: string; saved_at: string };
const HOW = { added: "border-success bg-success/8", gone: "border-danger bg-danger/8 opacity-70", same: "border-transparent" };

/** What a page was before, the newest first, with what changed marked. Any of it can come back. */
export function PageHistory({ page, now, team, write, onClose, onRestored }: { page: string; now: { doc: Doc | null; title: string; edited_by: string | null }; team: Mate[]; write: boolean; onClose: () => void; onRestored: () => void }) {
  const { sb, session } = useApp();
  const list = useLoad(async () => must(await sb.from("page_versions").select("id, author_id, title, saved_at").eq("page_id", page).order("id", { ascending: false })) as Row[], `page-versions:${page}`);
  const [at, setAt] = useState(-1);
  const [marks, setMarks] = useState(true);
  const [busy, setBusy] = useState(false);
  const rows = list.data ?? [], v = rows[at], before = rows[at + 1];
  const docs = useLoad(async () => {
    const ids = [v?.id, before?.id].filter((x): x is number => x != null);
    const got = ids.length ? (must(await sb.from("page_versions").select("id, doc").in("id", ids)) as { id: number; doc: Doc | null }[]) : [];
    const of = (id?: number) => got.find((x) => x.id === id)?.doc ?? null;
    return { at, doc: v ? of(v.id) : now.doc, before: of(before?.id) };
  }, `page-version:${page}:${at}:${v?.id}:${before?.id}`);
  const shown = docs.data?.at === at ? docs.data : null;
  async function restore() {
    setBusy(true);
    const { error } = await sb.rpc("page_version_restore", { p_page: page, p_id: v!.id });
    setBusy(false);
    if (error) return notify(plainError(error.message, "Couldn't restore it"));
    notify("Page restored to that version");
    onRestored();
    onClose();
  }
  const all: { key: number; who: string | null; when: string; title: string }[] = [{ key: -1, who: now.edited_by, when: "Current", title: now.title }, ...rows.map((r, i) => ({ key: i, who: r.author_id, when: timeAgo(r.saved_at), title: r.title }))];
  return (
    <Modal title="Version history" wide onClose={onClose} footer={v && write ? <Button busy={busy} onClick={() => void restore()}>Restore this version</Button> : undefined}>
      {list.error ? <ErrorNote message={list.error} /> : !list.data ? <Loading /> : (
        <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
          <ul className="max-h-[56vh] space-y-px overflow-y-auto max-sm:max-h-40" aria-label="Versions">
            {all.map((x) => (
              <li key={x.key}>
                <button type="button" aria-pressed={x.key === at} onClick={() => setAt(x.key)} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover ${x.key === at ? "bg-pressed" : ""}`}>
                  <Avatar label={nameIn(team, x.who)} size={18} />
                  <span className="min-w-0"><span className="block wrap-anywhere">{x.who === session.user.id ? "You" : nameIn(team, x.who)}</span><span className="block text-[12px] text-muted">{x.when}</span></span>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 space-y-3">
            {before ? <label className="flex items-center gap-2 text-[13px]"><Switch label="Show changes" on={marks} onChange={setMarks} /> Show changes</label> : null}
            <div className="max-h-[52vh] min-h-32 overflow-y-auto rounded-lg border border-line-light p-3">
              {docs.error ? <ErrorNote message={docs.error} /> : !shown ? <Loading /> : (
                <RichPlaced value={{ files: "page_files" }}>
                  <h3 className="mb-3 text-[20px] font-semibold wrap-anywhere">{pageTitle(all.find((x) => x.key === at))}</h3>
                  {!shown.doc && !(before && marks) ? <Notice message="The page was empty." /> : before && marks ? changesIn(shown.before, shown.doc).map((b, i) => (
                    <div key={i} className={`my-1 border-l-2 py-0.5 pl-3 ${HOW[b.how]}`}>
                      {b.how === "same" ? null : <span className="sr-only">{b.how === "added" ? "Added: " : "Removed: "}</span>}
                      <RichView doc={{ type: "doc", content: [b.n] }} team={team} />
                    </div>
                  )) : <RichView doc={shown.doc} team={team} />}
                </RichPlaced>
              )}
            </div>
            {before && marks ? <p className="flex flex-wrap gap-x-4 text-[12px] text-muted"><span className="border-l-2 border-success pl-2">Added</span><span className="border-l-2 border-danger pl-2">Removed</span></p> : null}
          </div>
        </div>
      )}
    </Modal>
  );
}
