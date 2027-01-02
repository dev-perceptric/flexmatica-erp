"use client";

import { useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { AlignLeft, Bell, CheckSquare, Dollar, FileIcon, Gauge, Mail, Package, Plus, Repeat, Tag, Trash } from "../Icons";
import { Modal } from "../Overlay";
import { Sheet } from "../Sheet";
import { Button, ErrorNote, Field, IconButton, Input, Loading, must, Property, Section, Segmented, TextArea, useApp, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { rateProblem, type Every, EVERIES, SHORT, EVERY_LABEL } from "@/lib/quotes";
import { newRate, ruleOf } from "@/lib/rates";
import { attempt } from "./quoteBits";
import { MoneyInput, type Service } from "./QuoteLines";
import { ServiceTasks } from "./ServiceTasks";
import { RateFields } from "./RateFields";

/** What the agency sells, to drop into quotes. */
export function Services() {
  const { sb, ws } = useApp();
  const [open, setOpen] = useState<Service | "new" | null>(null);
  const list = useLoad(async () => must(await sb.from("services").select("id, name, description, price, every, rate, tasks").eq("workspace_id", ws.id).order("created_at")) as Service[], `${ws.id}:services`);
  async function remove(s: Service) {
    if (!(await askConfirm(`Delete “${s.name}”?`, { body: "Existing quotes keep it, with its price and its project tasks.", ok: "Delete", danger: true }))) return;
    if (await attempt(() => sb.from("services").delete().eq("id", s.id).select("id"), "Couldn't delete it")) list.reload();
  }
  return (
    <Section
      icon={<Package />}
      label="Services"
      count={list.data?.length}
      actions={
        <Button variant="plain" onClick={() => setOpen("new")}>
          <Plus size={14} /> New service
        </Button>
      }
    >
      {list.error ? <ErrorNote message={list.error} /> : null}
      {list.data ? null : <Loading />}
      {list.data ? (
        <Sheet
          label="Services"
          min={440}
          cols={[{ label: "Service", icon: <Package /> }, { label: "Billing", icon: <Repeat />, width: 100 }, { label: "Price", icon: <Dollar />, right: true, width: 156 }, { label: "Actions", hideLabel: true, width: 48 }]}
          rows={list.data.map((s) => ({
            key: s.id,
            open: () => setOpen(s),
            cells: [
              s.name,
              EVERY_LABEL[s.every],
              <span key="p" className="tabular-nums wrap-anywhere">{s.rate ? <>{ruleOf(s.rate, ws.currency)}<span className="block text-[12px] text-muted">{formatMoney(s.price, ws.currency)} to {formatMoney(s.rate.most, ws.currency)}</span></> : <>{formatMoney(s.price, ws.currency)}{SHORT[s.every]}</>}</span>,
              <IconButton key="x" label={`Delete ${s.name}`} align="end" className="size-6 hover:!text-danger" onClick={() => void remove(s)}>
                <Trash size={13} />
              </IconButton>,
            ],
          }))}
        />
      ) : null}
      {open ? <ServiceForm of={open === "new" ? null : open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); list.reload(); }} /> : null}
    </Section>
  );
}

export function ServiceForm({ of, onClose, onSaved }: { of: Service | null; onClose: () => void; onSaved: () => void }) {
  const { sb, ws } = useApp();
  const [s, setS] = useState<Omit<Service, "id">>(of ?? { name: "", description: "", price: 0, every: "month", rate: null, tasks: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (part: Partial<Service>) => {
    setS({ ...s, ...part });
    setError("");
  };
  async function save() {
    if (busy) return;
    if (!s.name.trim()) return setError("Name required");
    const why = s.rate ? rateProblem({ name: s.name, price: s.price, rate: s.rate }) : s.price ? null : "Price required";
    if (why) return setError(why);
    setBusy(true);
    const row = { name: s.name.trim(), description: s.description, price: s.price, every: s.every, rate: s.rate ?? null, tasks: s.tasks ?? [] };
    const done = await attempt(() => (of ? sb.from("services").update(row).eq("id", of.id) : sb.from("services").insert({ ...row, workspace_id: ws.id })).select("id"));
    setBusy(false);
    if (done) onSaved();
  }
  return (
    <Modal
      title={of ? "Edit service" : "New service"}
      onClose={onClose}
      submit
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name">
          <Input aria-label="Name" autoFocus maxLength={200} placeholder="Marketing retainer" value={s.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field icon={<Repeat />} label="Billing">
          <Segmented<Every> value={s.every} onChange={(every) => set({ every, ...(every === "month" ? {} : { rate: null }) })} options={EVERIES.map((value) => ({ value, label: EVERY_LABEL[value] }))} />
        </Field>
        {s.every === "month" ? (
          <Field icon={<Gauge />} label="Pricing">
            <Segmented<"fixed" | "variable"> value={s.rate ? "variable" : "fixed"} onChange={(v) => set({ rate: v === "variable" ? newRate("unit") : null })} options={[{ value: "fixed", label: "Fixed price" }, { value: "variable", label: "Variable price" }]} />
          </Field>
        ) : null}
        {s.rate ? (
          <RateFields price={s.price} rate={s.rate} currency={ws.currency} onChange={set} />
        ) : (
          <Field icon={<Dollar />} label="Price">
            <MoneyInput label="Price" currency={ws.currency} value={s.price} onChange={(price) => set({ price })} />
          </Field>
        )}
        <Field icon={<AlignLeft />} label="Description">
          <TextArea aria-label="Description" rows={4} maxLength={4000} value={s.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <Field icon={<CheckSquare />} label="Tasks">
          <ServiceTasks tasks={s.tasks ?? []} onChange={(tasks) => set({ tasks })} />
        </Field>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** Emails about open quotes. */
export function QuoteSettings() {
  const { sb, ws } = useApp();
  const emailed = useMail();
  const rec = useLoad(async () => must(await sb.from("workspaces").select("reminders, week_mail").eq("id", ws.id).single()) as { reminders: boolean; week_mail: boolean }, `${ws.id}:quote-settings`);
  if (!emailed) return null;
  const save = async (what: { reminders: boolean } | { week_mail: boolean }) => {
    if (await attempt(() => sb.from("workspaces").update(what).eq("id", ws.id).select("id"))) rec.reload();
  };
  return (
    <Section icon={<FileIcon />} label="Quote settings">
      {rec.error ? <ErrorNote message={rec.error} /> : null}
      {rec.data ? (
        <div className="mt-1 space-y-0.5">
          <Property icon={<Bell />} label="Reminders">
            <span className="flex"><Segmented value={rec.data.reminders ? "on" : "off"} onChange={(v: "on" | "off") => void save({ reminders: v === "on" })} options={[{ value: "on", label: "Automatic" }, { value: "off", label: "Off" }]} /></span>
          </Property>
          <Property icon={<Mail />} label="Weekly summary">
            <span className="flex"><Segmented value={rec.data.week_mail ? "on" : "off"} onChange={(v: "on" | "off") => void save({ week_mail: v === "on" })} options={[{ value: "on", label: "Mondays" }, { value: "off", label: "Off" }]} /></span>
          </Property>
        </div>
      ) : (
        <Loading />
      )}
    </Section>
  );
}
