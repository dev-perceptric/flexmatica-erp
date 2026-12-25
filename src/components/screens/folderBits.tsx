"use client";

import { useState } from "react";
import { askConfirm, askText } from "../Dialogs";
import { Check, Folder, FolderPlus, X } from "../Icons";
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

/** The folders as tiles, over the list of proposals. */
export function FolderTiles({ folders, onOpen }: { folders: Folders; onOpen: (id: string) => void }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2 px-4 py-4">
      {folders.list.map((f) => (
        <li key={f.id}>
          <button type="button" onClick={() => onOpen(f.id)} className="flex h-full w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left shadow-card transition-colors duration-[var(--duration-fast)] hover:bg-hover">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sky-soft text-sky"><Folder size={16} /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium wrap-anywhere">{f.name}</span>
              <span className="block text-[12px] text-muted tabular-nums">{f.quotes[0]?.count ?? 0} {f.quotes[0]?.count === 1 ? "proposal" : "proposals"}</span>
            </span>
          </button>
        </li>
      ))}
      <li>
        <button type="button" onClick={() => void folders.add()} className="flex h-full min-h-[54px] w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-muted transition-colors duration-[var(--duration-fast)] hover:bg-hover hover:text-ink">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-gray-soft"><FolderPlus size={16} /></span>
          New folder
        </button>
      </li>
    </ul>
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
