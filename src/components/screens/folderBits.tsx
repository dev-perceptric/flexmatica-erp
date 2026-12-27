"use client";

import { useRef, useState } from "react";
import { MENU_ROW } from "../CellPicker";
import { askConfirm, askText } from "../Dialogs";
import { Check, ChevronRight, Folder, FolderPlus, Pencil, Trash, X } from "../Icons";
import { Floating } from "../Floating";
import { Modal } from "../Overlay";
import { must, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { attempt } from "./quoteBits";

export type FolderRow = { id: string; name: string; quotes: { count: number }[] };

/** The agency's proposal folders, and what can be done with them. */
export function useFolders() {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => must(await sb.from("folders").select("id, name, quotes(count)").eq("workspace_id", ws.id).neq("quotes.proposal", "[]").order("name")) as unknown as FolderRow[], `${ws.id}:folders`, `scr:${ws.id}:folders`);
  const taken = (name: string) => rec.data?.some((f) => f.name.trim().toLowerCase() === name.trim().toLowerCase());
  async function add(): Promise<string | null> {
    const name = (await askText("New folder", { placeholder: "Folder name", ok: "Create" }))?.trim().slice(0, 80);
    if (!name) return null;
    if (taken(name)) return notify("A folder with this name already exists"), null;
    const made = await attempt(() => sb.from("folders").insert({ workspace_id: ws.id, name }).select("id").single(), "Couldn't create the folder");
    rec.reload();
    return made ? (made.data as { id: string }).id : null;
  }
  return {
    rec,
    list: rec.data ?? [],
    add,
    async rename(f: FolderRow) {
      const name = (await askText("Folder name", { initial: f.name }))?.trim().slice(0, 80);
      if (!name || name === f.name) return;
      if (name.toLowerCase() !== f.name.toLowerCase() && taken(name)) return notify("A folder with this name already exists");
      if (await attempt(() => sb.from("folders").update({ name }).eq("id", f.id).select("id").single(), "Couldn't rename the folder")) rec.reload();
    },
    async remove(f: FolderRow) {
      if (!(await askConfirm(`Delete “${f.name}”?`, { body: "Its proposals will be kept.", ok: "Delete", danger: true }))) return false;
      const done = await attempt(() => sb.from("folders").delete().eq("id", f.id).select("id"), "Couldn't delete the folder");
      if (done) rec.reload();
      return Boolean(done);
    },
    async file(ids: string[], folder: string | null) {
      const done = await attempt(() => sb.rpc("quotes_file", { p_ids: ids, p_folder: folder }), "Couldn't move it");
      if (done) rec.reload();
      return Boolean(done);
    },
  };
}
export type Folders = ReturnType<typeof useFolders>;

/** Which folder the list shows, and what can be done with it. */
export function FolderPicker({ folders, at, onPick, onRemoved }: { folders: Folders; at: FolderRow | undefined; onPick: (id: string | null) => void; onRemoved: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const row = (key: string, icon: React.ReactNode, label: string, run: () => void, more: { count?: number; on?: boolean; danger?: boolean } = {}) => (
    <button
      key={key}
      type="button"
      role={more.on === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={more.on}
      onClick={() => {
        setOpen(false);
        run();
      }}
      className={`${MENU_ROW} hover:bg-hover ${more.danger ? "!text-danger" : ""}`}
    >
      <span className={`shrink-0 ${more.danger ? "" : "text-faint"}`}>{icon}</span>
      <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
      {more.count === undefined ? null : <span className="shrink-0 text-faint tabular-nums">{more.count}</span>}
      {more.on === undefined ? null : <span className="flex w-3.5 shrink-0 text-signal">{more.on ? <Check size={14} /> : null}</span>}
    </button>
  );
  return (
    <div className="relative min-w-0" ref={ref}>
      <button type="button" aria-label={`Folder: ${at?.name ?? "All folders"}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className={`flex h-8 max-w-full items-center gap-2 rounded-md px-2 text-[13px] font-medium hover:bg-hover aria-expanded:bg-pressed ${at ? "bg-signal-soft text-signal-ink" : ""}`}>
        <Folder size={14} className={`shrink-0 ${at ? "" : "text-muted"}`} />
        <span className="max-w-48 truncate">{at?.name ?? "All folders"}</span>
        <ChevronRight size={13} className={`shrink-0 rotate-90 ${at ? "" : "text-faint"}`} />
      </button>
      {open ? (
        <Floating anchor={ref} gap={6} role="menu" aria-label="Folder" onClose={() => setOpen(false)} className="flex max-h-[min(420px,60vh)] w-64 flex-col rounded-lg bg-panel p-1 shadow-pop">
          <div className="min-h-0 overflow-y-auto">
            {row("all", <Folder size={14} />, "All folders", () => onPick(null), { on: !at })}
            {folders.list.map((f) => row(f.id, <Folder size={14} />, f.name, () => onPick(f.id), { count: f.quotes[0]?.count ?? 0, on: f.id === at?.id }))}
          </div>
          <div className="mt-1 shrink-0 border-t border-line pt-1">
            {row("new", <FolderPlus size={14} />, "New folder", () => void folders.add().then((id) => id && onPick(id)))}
            {at ? row("rename", <Pencil size={14} />, "Rename folder", () => void folders.rename(at)) : null}
            {at ? row("delete", <Trash size={14} />, "Delete folder", () => void folders.remove(at).then((gone) => gone && onRemoved()), { danger: true }) : null}
          </div>
        </Floating>
      ) : null}
    </div>
  );
}

/** Where the ticked proposals go. */
export function MoveDialog({ folders, ids, at, onClose, onMoved }: { folders: Folders; ids: string[]; at: string | null; onClose: () => void; onMoved: () => void }) {
  const [busy, setBusy] = useState(false);
  async function go(folder: string | null) {
    if (busy) return;
    setBusy(true);
    if (await folders.file(ids, folder)) {
      onMoved();
      onClose();
    } else setBusy(false);
  }
  const row = (key: string, icon: React.ReactNode, label: string, run: () => void, on = false) => (
    <li key={key}>
      <button type="button" disabled={busy} onClick={run} className="flex min-h-9 w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-hover [&_svg]:text-faint">
        {icon}
        <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
        {on ? <Check size={14} /> : null}
      </button>
    </li>
  );
  return (
    <Modal title="Folder" onClose={onClose}>
      <ul className="-mx-2 max-h-[50vh] overflow-y-auto">
        {folders.list.map((f) => row(f.id, <Folder size={15} />, f.name, () => void go(f.id), f.id === at))}
        {at || ids.length > 1 ? row("none", <X size={15} />, "No folder", () => void go(null)) : null}
        {row("new", <FolderPlus size={15} />, "New folder", () => void folders.add().then((id) => (id ? go(id) : undefined)))}
      </ul>
    </Modal>
  );
}
