"use client";

import { useRef, useState } from "react";
import { DateMenu } from "../CellPicker";
import { useTeamChoices } from "../FieldColumns";
import { Bell, Calendar, CalendarCheck, CalendarClock, Folder, Handshake, Hash, Mail, Pause, Users } from "../Icons";
import { Select } from "../Select";
import { must, Property, quiet, Section, Switch, useApp, useLoad } from "../ui";
import { fmtDay } from "@/lib/format";
import type { FormKind } from "./bits";

export type Options = { paused: boolean; opens_on: string | null; closes_on: string | null; most: number | null; notify: boolean; thanks: boolean; deal: boolean; owner_id: string | null; /** Its submissions also become requests there. */ project_id: string | null };

function Day({ label, value, onChange }: { label: string; value: string | null; onChange: (d: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={quiet}>{value ? fmtDay(value, { year: true }) : <span className="text-faint">None</span>}</button>
      {open ? <DateMenu anchor={ref} label={label} value={value} onPick={(d) => { onChange(d ? d.slice(0, 10) : null); setOpen(false); }} onClose={() => setOpen(false)} onTab={() => setOpen(false)} /> : null}
    </>
  );
}

export function FormSettings({ kind, o, set }: { kind: FormKind; o: Options; set: (part: Partial<Options>) => void }) {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const projects = useLoad(async () => must(await sb.from("projects").select("id, name").eq("workspace_id", ws.id).contains("parts", ["requests"]).is("archived_at", null).order("name")) as { id: string; name: string }[], `${ws.id}:asking-projects`);
  const [most, setMost] = useState(o.most === null ? "" : String(o.most));
  const toggle = (icon: React.ReactNode, label: string, key: "paused" | "notify" | "thanks" | "deal") => <Property icon={icon} label={label}><span className="flex min-h-8 items-center px-2"><Switch label={label} on={o[key]} onChange={(v) => set({ [key]: v })} /></span></Property>;
  return (
    <div className="w-full max-w-[720px] space-y-9 px-(--gutter) py-5 md:py-6">
      <Section icon={<CalendarClock size={14} />} label="Availability">
        <div className="mt-2 space-y-0.5">
          {toggle(<Pause />, "Paused", "paused")}
          {kind === "lead" ? (
            <>
              <Property icon={<Calendar />} label="Opening date"><Day label="Opening date" value={o.opens_on} onChange={(opens_on) => set({ opens_on, ...(opens_on && o.closes_on && o.closes_on < opens_on ? { closes_on: null } : {}) })} /></Property>
              <Property icon={<CalendarCheck />} label="Closing date"><Day label="Closing date" value={o.closes_on} onChange={(closes_on) => set({ closes_on, ...(closes_on && o.opens_on && closes_on < o.opens_on ? { opens_on: null } : {}) })} /></Property>
              <Property icon={<Hash />} label="Submission limit"><input aria-label="Submission limit" inputMode="numeric" placeholder="None" className={quiet} value={most} onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setMost(v); set({ most: Number(v) >= 1 ? Math.min(100000, Number(v)) : null }); }} /></Property>
            </>
          ) : null}
        </div>
      </Section>
      <Section icon={<Handshake size={14} />} label="CRM">
        <div className="mt-2 space-y-0.5">
          <Property icon={<Users />} label="Owner"><Select className={quiet} ariaLabel="Owner" placeholder="Select" value={o.owner_id ?? ""} onChange={(v) => set({ owner_id: v })} options={team.map((m) => ({ value: m.value, label: m.label }))} /></Property>
          <Property icon={<Folder />} label="Requests go to"><Select className={quiet} ariaLabel="Requests go to" value={o.project_id ?? ""} onChange={(v) => set({ project_id: v || null })} options={[{ value: "", label: "No project" }, ...(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))]} /></Property>
          {kind === "lead" ? toggle(<Handshake />, "New deal per lead", "deal") : null}
        </div>
      </Section>
      <Section icon={<Mail size={14} />} label="Emails">
        <div className="mt-2 space-y-0.5">
          {toggle(<Bell />, "Notification to owner", "notify")}
          {toggle(<Mail />, "Confirmation to sender", "thanks")}
        </div>
      </Section>
    </div>
  );
}
