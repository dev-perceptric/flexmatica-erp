"use client";

import { useState } from "react";
import { askConfirm, askText } from "./Dialogs";
import { useTeamChoices } from "./FieldColumns";
import { useFavorites } from "./useFavorites";
import { Copy, Lock, LinkIcon, MoreHorizontal, Pencil, Star, Trash, Users } from "./Icons";
import { listError, type SavedView, type useViews } from "./ListTools";
import { Modal } from "./Overlay";
import { Menu } from "./RecordBits";
import { copyLink } from "./screens/quoteBits";
import { Avatar, Button, Checkbox, Segmented, useApp } from "./ui";
import { notify } from "./Undo";
import { withRetry } from "@/lib/retry";
import { viewPath } from "@/lib/viewPaths";

/** What can be done with the open view: name it, copy it, share it, lock it, keep it at hand. */
export function ViewMenu({ v, view }: { v: ReturnType<typeof useViews>; view: SavedView }) {
  const { sb, ws, session } = useApp();
  const fav = useFavorites();
  const [sharing, setSharing] = useState(false);
  const mine = view.owner_id === session.user.id;
  const boss = mine || (!view.private && ws.role !== "member");
  const edits = !view.locked && (boss || view.view_people.some((p) => p.user_id === session.user.id && p.can_edit));
  const starred = fav.has("view", view.id);
  const run = (fn: () => Promise<unknown>): Promise<unknown> => fn().catch((e) => listError(e instanceof Error ? e.message : String(e), () => void run(fn)));
  async function change(body: Partial<Pick<SavedView, "name" | "locked">>) {
    const { data, error } = await withRetry(() => sb.from("views").update(body).eq("id", view.id).select("id"));
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error("This view can't be changed any more");
    v.reload();
  }
  async function rename() {
    const name = (await askText("Rename view", { initial: view.name, ok: "Rename" }))?.trim();
    if (name && name !== view.name) await run(() => change({ name }));
  }
  async function remove() {
    if (await askConfirm(`Delete “${view.name}”?`, { ok: "Delete", danger: true })) await run(() => v.remove(view.id));
  }
  return (
    <>
      <Menu
        label="View options"
        icon={view.locked ? <Lock size={14} /> : <MoreHorizontal size={15} />}
        items={[
          { label: starred ? "Remove from favorites" : "Add to favorites", icon: <Star size={14} />, onClick: () => void run(() => fav.toggle("view", view.id)) },
          { label: "Copy link", icon: <LinkIcon size={14} />, onClick: () => void copyLink(`${window.location.origin}${viewPath(view.object, view.project_id ?? view.team_id, view.id)}`) },
          { label: "Duplicate", icon: <Copy size={14} />, onClick: () => void run(() => v.saveNew(`Copy of ${view.name}`.slice(0, 80), v.config)) },
          ...(edits ? [{ label: "Rename", icon: <Pencil size={14} />, onClick: () => void rename() }] : []),
          ...(mine ? [{ label: "Who can see it", icon: <Users size={14} />, onClick: () => setSharing(true) }] : []),
          ...(boss ? [{ label: view.locked ? "Unlock" : "Lock", icon: <Lock size={14} />, onClick: () => void run(() => change({ locked: !view.locked }).then(() => notify(view.locked ? "View unlocked" : "View locked. Nobody can change it until you unlock it."))) }] : []),
          ...(boss ? [{ label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() }] : []),
        ]}
      />
      {sharing ? <Share view={view} onClose={() => setSharing(false)} onDone={() => { setSharing(false); v.reload(); }} /> : null}
    </>
  );
}

type Who = "team" | "me" | "some";
function Share({ view, onClose, onDone }: { view: SavedView; onClose: () => void; onDone: () => void }) {
  const { sb, ws, session } = useApp();
  const team = useTeamChoices(sb, ws.id).filter((m) => m.value !== session.user.id);
  const [who, setWho] = useState<Who>(!view.private ? "team" : view.view_people.length ? "some" : "me");
  const [people, setPeople] = useState(() => new Map(view.view_people.map((p) => [p.user_id, p.can_edit])));
  const [busy, setBusy] = useState(false);
  const put = (id: string, edit: boolean | null) => { const next = new Map(people); if (edit === null) next.delete(id); else next.set(id, edit); setPeople(next); };
  async function save() {
    setBusy(true);
    const { error } = await withRetry(() => sb.rpc("view_share", { p_id: view.id, p_private: who !== "team", p_people: who === "some" ? [...people].map(([id, edit]) => ({ id, edit })) : [] }));
    setBusy(false);
    if (error) return listError(error.message);
    notify(who === "team" ? "Everyone on your team sees this view" : who === "me" || !people.size ? "Only you see this view" : "Shared");
    onDone();
  }
  return (
    <Modal title="Who can see it" onClose={onClose} submit footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-4">
        <Segmented value={who} onChange={setWho} options={[{ value: "team", label: "Whole team" }, { value: "some", label: "Some people" }, { value: "me", label: "Only me" }]} />
        <p className="text-[13px] text-muted">{who === "team" ? "Everyone on your team sees this view. You, an owner or an admin can change it." : who === "me" ? "Nobody else sees this view, owners and admins included." : "Pick who sees it. They only find what they can open themselves."}</p>
        {who === "some" ? (
          <ul className="divide-y divide-line-light">
            {team.map((m) => (
              <li key={m.value} className="flex min-h-11 flex-wrap items-center gap-2 py-1.5 text-[13px]">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                  <Checkbox checked={people.has(m.value)} onChange={(on) => put(m.value, on ? false : null)} />
                  <Avatar label={m.label} size={20} />
                  <span className="min-w-0 wrap-anywhere">{m.label}</span>
                </label>
                {people.has(m.value) ? <Segmented value={people.get(m.value) ? "edit" : "see"} onChange={(x) => put(m.value, x === "edit")} options={[{ value: "see", label: "Can see" }, { value: "edit", label: "Can edit" }]} /> : null}
              </li>
            ))}
            {!team.length ? <li className="py-3 text-[13px] text-muted">There&apos;s nobody else on your team yet.</li> : null}
          </ul>
        ) : null}
      </div>
    </Modal>
  );
}
