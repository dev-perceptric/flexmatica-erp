"use client";

import { useState } from "react";
import { askConfirm } from "../Dialogs";
import { ArrowDown, ArrowUp, Plus, Trash } from "../Icons";
import { FieldGroup } from "../RecordBits";
import { Select } from "../Select";
import { Badge, Button, IconButton, inputClass, useApp } from "../ui";
import { notify } from "../Undo";
import type { Tone } from "@/lib/projects";
import { plainError, withRetry } from "@/lib/retry";
import { useTaskLabels, type Label } from "./taskBits";

/** A project's labels: their names, colors, groups and order. Everyone can add one by typing it on a task. */
export function ProjectLabels({ project, colors, onChanged }: { project: string; colors: { value: Tone; label: string }[]; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const labels = useTaskLabels(project);
  const [name, setName] = useState("");
  async function put(run: () => PromiseLike<{ error: { message: string } | null }>, failed = "Couldn't save") {
    const { error } = await withRetry(run);
    if (error) notify(plainError(error.message, failed));
    labels.reload();
    onChanged();
    return !error;
  }
  const save = (l: Partial<Label>) => put(() => sb.rpc("task_label_save", { p_ws: ws.id, p_project: project, p_name: l.name, p_color: l.color ?? null, p_group: l.grp ?? "", p_id: l.id ?? null }));
  const move = (i: number, by: number) => { const ids = labels.rows.map((l) => l.id); const [id] = ids.splice(i, 1); ids.splice(i + by, 0, id!); return put(() => sb.rpc("task_labels_order", { p_project: project, p_ids: ids })); };
  async function remove(l: Label) {
    if (await askConfirm(`Delete the label “${l.name}”?`, { body: "It's taken off every task that has it.", ok: "Delete", danger: true })) await put(() => sb.rpc("task_label_remove", { p_id: l.id }));
  }
  return (
    <FieldGroup id="project:labels" title="Labels" count={labels.rows.length || undefined}>
      <div className="space-y-2 px-2 pt-1">
        <p className="text-[12px] text-muted">A group keeps labels of one sort together, like Channel or Phase.</p>
        {labels.rows.map((l, i) => (
          <div key={l.id} className="flex flex-wrap items-center gap-2 border-b border-line-light pb-2">
            <Edit label={`Name of ${l.name}`} value={l.name} required onSave={(v) => save({ ...l, name: v })} />
            <Edit label={`Group of ${l.name}`} value={l.grp} placeholder="Group" onSave={(v) => save({ ...l, grp: v })} />
            <Select key={l.color} className="!w-28" ariaLabel={`Color of ${l.name}`} value={l.color} onChange={(color) => void save({ ...l, color })} options={colors} />
            <span className="flex items-center">
              <Badge tone={l.color}>{l.name}</Badge>
              <IconButton label="Move up" className="size-7" disabled={!i} onClick={() => void move(i, -1)}><ArrowUp size={13} /></IconButton>
              <IconButton label="Move down" className="size-7" disabled={i === labels.rows.length - 1} onClick={() => void move(i, 1)}><ArrowDown size={13} /></IconButton>
              <IconButton label={`Delete ${l.name}`} align="end" className="size-7 hover:!text-danger" onClick={() => void remove(l)}><Trash size={13} /></IconButton>
            </span>
          </div>
        ))}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save({ name: name.trim() }).then((ok) => ok && setName("")); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="New label" aria-label="New label" className={`${inputClass} flex-1`} />
          <Button type="submit" variant="ghost" disabled={!name.trim()}><Plus size={13} /> Add label</Button>
        </form>
      </div>
    </FieldGroup>
  );
}

/** A short text that saves when it's left. */
export function Edit({ label, value, placeholder, required = false, onSave }: { label: string; value: string; placeholder?: string; required?: boolean; onSave: (v: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const put = async () => {
    const next = draft?.trim();
    if (next !== undefined && next !== value && (next || !required)) await onSave(next);
    setDraft(null);
  };
  return <input value={draft ?? value} maxLength={required ? 40 : 60} placeholder={placeholder} aria-label={label} onChange={(e) => setDraft(e.target.value)} onBlur={() => void put()} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className={`${inputClass} !w-auto min-w-20 flex-1`} />;
}
