"use client";

import { useState } from "react";
import { useTeamChoices } from "../FieldColumns";
import { Plus, Trash } from "../Icons";
import { Modal } from "../Overlay";
import { Select } from "../Select";
import { Button, ErrorNote, Field, IconButton, Switch, useApp } from "../ui";
import type { ServiceSeed } from "@/lib/planning";
import { SeedFields } from "./Seeds";

const EVERY = [{ value: "", label: "Once" }, { value: "week", label: "Every week" }, { value: "month", label: "Every month" }];
const how = (s: ServiceSeed) => `${EVERY.find((e) => e.value === (s.repeat?.every ?? ""))!.label}${s.once ? "" : ", for each one sold"}`;

/** The tasks a service brings when a quote with it is paid. */
export function ServiceTasks({ tasks, onChange }: { tasks: ServiceSeed[]; onChange: (t: ServiceSeed[]) => void }) {
  const [open, setOpen] = useState<number | "new" | null>(null);
  return (
    <div className="space-y-1">
      {tasks.length ? (
        <ul className="divide-y divide-line-light text-[13px]">
          {tasks.map((t, i) => (
            <li key={i} className="flex min-h-9 items-center gap-2">
              <button type="button" onClick={() => setOpen(i)} className="min-w-0 flex-1 text-left wrap-anywhere hover:underline">{t.title}</button>
              <span className="text-[12px] text-muted">{how(t)}</span>
              <IconButton label={`Remove ${t.title}`} align="end" className="size-7 hover:!text-danger" onClick={() => onChange(tasks.filter((_, x) => x !== i))}><Trash size={13} /></IconButton>
            </li>
          ))}
        </ul>
      ) : <p className="text-[12px] text-muted">Added to the client&apos;s project once a quote with this service is paid.</p>}
      <Button variant="ghost" onClick={() => setOpen("new")}><Plus size={13} /> Add task</Button>
      {open !== null ? <One was={open === "new" ? null : tasks[open]!} onClose={() => setOpen(null)} onDone={(t) => { onChange(open === "new" ? [...tasks, t] : tasks.map((x, i) => (i === open ? t : x))); setOpen(null); }} /> : null}
    </div>
  );
}

function One({ was, onClose, onDone }: { was: ServiceSeed | null; onClose: () => void; onDone: (t: ServiceSeed) => void }) {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const [v, setV] = useState<ServiceSeed>(was ?? { title: "" });
  const [error, setError] = useState("");
  const save = () => (v.title.trim() ? onDone(v) : setError("Title required"));
  return (
    <Modal title={was ? "Edit task" : "New task"} wide submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>{was ? "Save" : "Add"}</Button></>}>
      <div className="space-y-4">
        <Field label="Comes"><Select ariaLabel="Comes" value={v.repeat?.every ?? ""} onChange={(every) => setV({ ...v, repeat: every ? { every: every as "week" | "month", step: 1 } : undefined })} options={EVERY} /></Field>
        <div className="flex items-start gap-3 text-[13px]"><Switch label="For each one sold" on={!v.once} onChange={(each) => setV({ ...v, once: each ? undefined : true })} /><span className="min-w-0"><span className="block font-medium">For each one sold</span><span className="block text-[12px] text-muted">Selling 4 adds it 4 times. Above 30 it comes once, with the number in its title. What&apos;s sold by the hour always comes once.</span></span></div>
        <SeedFields v={v} set={(patch) => setV((now) => ({ ...now, ...patch }))} team={team} people={team} labels={[]} plan={{ parts: [], cycles: [], modules: [], milestones: [], progress: new Map() }} unit="hours" />
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
