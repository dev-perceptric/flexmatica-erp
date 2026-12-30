"use client";

import { useState } from "react";
import { Archive } from "../Icons";
import { countOf } from "../ListTools";
import { Modal } from "../Overlay";
import { Avatar, Badge, Button, ErrorNote, useApp } from "../ui";
import { notify } from "../Undo";
import type { Mate } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { Faces, type Label } from "./taskBits";
import { Several } from "./TaskSheet";
import type { SupabaseClient } from "@supabase/supabase-js";

/** What several ticked tasks can be put through at once, beside editing one field of them. `closed` counts the finished ones. */
export const taskActions = (sb: SupabaseClient, reload: () => void, closed: (ids: string[]) => number) => [
  {
    label: "Archive",
    icon: <Archive size={14} />,
    run: async (ids: string[]) => {
      if (closed(ids) < ids.length) return notify("Only done or cancelled tasks can be archived");
      const put = (on: boolean) => withRetry(() => sb.rpc("task_archive", { p_ids: ids, p_on: on }));
      const { error } = await put(true);
      reload();
      if (error) return notify(plainError(error.message, "Couldn't archive them"));
      notify(`Archived ${countOf(ids.length, "tasks")}`, { label: "Undo", run: () => void put(false).then(({ error: e }) => { if (e) notify(plainError(e.message, "Couldn't restore them")); reload(); }) });
    },
  },
];

/** Adds people and labels to several tasks, or takes them off, and leaves the others each task has. */
export function BulkPeople({ ids, people, team, labels, onClose, onDone }: { ids: string[]; people: Mate[]; team: Mate[]; labels: Label[]; onClose: () => void; onDone: () => void }) {
  const { sb } = useApp();
  const [v, setV] = useState({ addPeople: [] as string[], dropPeople: [] as string[], addLabels: [] as string[], dropLabels: [] as string[] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const none = !Object.values(v).some((x) => x.length);
  async function apply() {
    if (busy || none) return;
    setBusy(true);
    const { data, error: e } = await withRetry(() => sb.rpc("tasks_adjust", { p_ids: ids, p_add_labels: v.addLabels, p_drop_labels: v.dropLabels, p_add_people: v.addPeople, p_drop_people: v.dropPeople }));
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't save"));
    notify(`Changed ${countOf(Number(data), "tasks")}`);
    onDone();
  }
  const mates = people.map((m) => ({ value: m.value, label: m.label, look: <span className="flex min-w-0 items-center gap-2"><Avatar label={m.label} size={18} /><span className="min-w-0 wrap-anywhere">{m.label}</span></span> }));
  const tags = labels.map((l) => ({ value: l.name, label: l.name, look: <Badge tone={l.color}>{l.name}</Badge> }));
  const who = (key: "addPeople" | "dropPeople", label: string) => <Several name="people" label={label} empty="Nobody" placeholder="Find a teammate" picked={v[key]} choices={mates} show={<Faces who={v[key]} team={team} names />} onSave={async (x) => { setV((n) => ({ ...n, [key]: x })); return true; }} />;
  const tag = (key: "addLabels" | "dropLabels", label: string) => <Several name="labels" label={label} empty="None" placeholder={key === "addLabels" ? "Find or add a label" : "Find a label"} add={key === "addLabels"} picked={v[key]} choices={tags} show={<span className="flex flex-wrap gap-1">{v[key].map((l) => <Badge key={l} tone={labels.find((x) => x.name === l)?.color ?? "gray"}>{l}</Badge>)}</span>} onSave={async (x) => { setV((n) => ({ ...n, [key]: x })); return true; }} />;
  return (
    <Modal title={`Edit ${countOf(ids.length, "tasks")}`} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} disabled={none} onClick={() => void apply()}>Apply</Button></>}>
      <div>{who("addPeople", "Add people")}{who("dropPeople", "Remove people")}{tag("addLabels", "Add labels")}{tag("dropLabels", "Remove labels")}</div>
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}
