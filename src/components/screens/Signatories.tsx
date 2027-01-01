"use client";

import { useRef, useState } from "react";
import { DateMenu } from "../CellPicker";
import { CalendarClock, Signature, UserPlus } from "../Icons";
import { Select, selectField } from "../Select";
import { Button, Field, IconButton, Property, quiet, useApp } from "../ui";
import { notify } from "../Undo";
import { fmtDay } from "@/lib/format";
import { OPEN_DAYS } from "@/lib/quotes";
import { NewRecord } from "./shared";

export type Person = { id: string; name: string; email: string | null };
type Pick = { contact_id: string | null; second_id: string | null };

/** Who signs at the client, on a quote and on a contract of its own: one person, and a second one after them if need be. */
export function Signatories({ client, people, value, onAdded, onChange, boxed = false, error }: { /** Fields with boxes, side by side with the ones around them, instead of rows. */ boxed?: boolean; error?: string; client: { id: string; name: string }; people: Person[]; value: Pick; onAdded: (p: Person) => void; onChange: (p: Partial<Pick>) => void }) {
  const { sb } = useApp();
  const [adding, setAdding] = useState<keyof Pick | null>(null);
  const [two, setTwo] = useState(false);
  const can = people.filter((p) => p.email);
  const option = (p: Person) => ({ value: p.id, label: p.name, hint: p.email! });
  const look = boxed ? selectField : quiet;
  const add = (which: keyof Pick) => (
    <IconButton label="New person" align="end" onClick={() => setAdding(which)}>
      <UserPlus size={15} />
    </IconButton>
  );
  const pick = (which: keyof Pick, id: string | null) => onChange(which === "contact_id" && id === value.second_id ? { contact_id: id, second_id: null } : { [which]: id });
  const one = can.length ? (
    <span className="flex items-center gap-1">
      <Select className={look} ariaLabel="Signatory" placeholder={boxed ? "Choose…" : "None"} value={value.contact_id ?? ""} onChange={(v) => pick("contact_id", v)} options={can.map(option)} />
      {add("contact_id")}
    </span>
  ) : boxed ? (
    <Button variant="ghost" onClick={() => setAdding("contact_id")}>
      <UserPlus size={14} /> New person
    </Button>
  ) : (
    <button type="button" onClick={() => setAdding("contact_id")} className={`${quiet} flex items-center gap-1.5 text-muted`}>
      <UserPlus size={14} /> New person
    </button>
  );
  const second = (
    <span className="flex items-center gap-1">
      <Select className={`${look} ${value.second_id ? "" : "text-muted"}`} ariaLabel="Second signatory" value={value.second_id ?? ""} onChange={(v) => pick("second_id", v || null)} options={[{ value: "", label: "None" }, ...can.filter((p) => p.id !== value.contact_id).map(option)]} />
      {add("second_id")}
    </span>
  );
  const both = Boolean(value.contact_id) && (!boxed || two || Boolean(value.second_id));
  return (
    <>
      {boxed ? (
        <div data-need>
          <Field icon={<Signature />} label="Signatory" error={error} aside={value.contact_id && !both ? <button type="button" onClick={() => setTwo(true)} className="-m-2 rounded-md p-2 text-[12px] text-muted hover:text-ink">Add second signatory</button> : null}>
            {one}
          </Field>
        </div>
      ) : (
        <Property icon={<Signature />} label="Signatory">{one}</Property>
      )}
      {!both ? null : boxed ? (
        <div className="sm:col-start-2">
          <Field icon={<Signature />} label="Second signatory">{second}</Field>
        </div>
      ) : (
        <Property icon={<Signature />} label="Second signatory">{second}</Property>
      )}
      {adding ? (
        <NewRecord
          type="person"
          client={client}
          onClose={() => setAdding(null)}
          onMade={async (made) => {
            const which = adding;
            setAdding(null);
            const { data: p } = await sb.from("contacts").select("id, name, email").eq("id", made).single();
            if (!p) return;
            onAdded(p as Person);
            if (p.email) pick(which, p.id as string);
            else notify(`Email address missing for ${p.name}`);
          }}
        />
      ) : null}
    </>
  );
}

/** The last day it can be signed. Without one it's counted from the day it's sent. */
export function ExpiryRow({ value, today, note, onChange }: { value: string | null; today: string; /** Said about a date that's easily missed. */ note?: string; onChange: (day: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const date = useRef<HTMLButtonElement>(null);
  return (
    <Property icon={<CalendarClock />} label="Expiry date">
      <button ref={date} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={quiet}>
        {value ? <span className={value < today ? "text-danger" : ""}>{fmtDay(value, { year: true })}</span> : `${OPEN_DAYS} days after sending`}
      </button>
      {note ? <p className="px-2 pb-1 text-[12px] text-muted">{note}</p> : null}
      {open ? (
        <DateMenu
          anchor={date}
          label="Expiry date"
          value={value}
          onPick={(d) => {
            onChange(d ? d.slice(0, 10) : null);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
          onTab={() => setOpen(false)}
        />
      ) : null}
    </Property>
  );
}
