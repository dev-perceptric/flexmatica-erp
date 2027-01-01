"use client";

import Link from "next/link";
import { useState } from "react";
import { askConfirm } from "../Dialogs";
import { FieldIcon, FieldLabel } from "../FieldIcon";
import { Banknote, Briefcase, Building, Calendar, Handshake, Mail, MoreHorizontal, Trash, Users, X } from "../Icons";
import { Sheet } from "../Overlay";
import { toneOfStage } from "../Pipelines";
import { Menu } from "../RecordBits";
import { RecordHead, RecordIcon } from "../RecordLayout";
import { deleteRecords, peopleMayGo, RecordPicker, type RecordName } from "../Records";
import { StageBar } from "../StageBar";
import { Avatar, Badge, CompanyLogo, ErrorNote, IconButton, Loading, useApp, useLoad } from "../ui";
import { deleteLater } from "../Undo";
import { fmtMoney } from "@/lib/format";
import { loadStages } from "@/lib/pipelines";
import { day, RecordFields, useSaveField } from "./shared";

type Person = { id: string; name: string; email: string | null; phone: string | null; title: string | null; owner_id: string | null; fields: Record<string, unknown> | null; created_at: string; companies: RecordName | null };
type Deal = { id: string; name: string; stage: string; pipeline_id: string; monthly: number | null; amount: number | null; close_date: string | null; next_step: string | null; owner_id: string | null; fields: Record<string, unknown> | null; created_at: string; companies: RecordName | null; contacts: RecordName | null };

/** A person or a deal, open beside the list it was picked from. */
export function RecordSheet({ type, id, onClose, onChanged }: { type: "person" | "deal"; id: string; onClose: () => void; onChanged: () => void }) {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => {
    const res = type === "person" ? await sb.from("contacts").select("id, name, email, phone, title, owner_id, fields, created_at, companies(id, name)").eq("id", id).maybeSingle() : await sb.from("deals").select("id, name, stage, pipeline_id, monthly, amount, close_date, next_step, owner_id, fields, created_at, companies(id, name), contacts(id, name)").eq("id", id).maybeSingle();
    if (res.error) throw new Error(res.error.message);
    if (!res.data) throw new Error("Record deleted");
    const row = res.data as unknown as Person | Deal;
    return { row, stages: "pipeline_id" in row ? await loadStages(sb, row.pipeline_id) : [] };
  }, `${type}:${id}`);
  const saved = () => {
    rec.reload();
    onChanged();
  };
  const save = useSaveField(type, id, saved);
  const [moving, setMoving] = useState<string | null>(null);
  async function moveTo(stage: string) {
    setMoving(stage);
    await save("stage", stage);
    setMoving(null);
  }
  async function remove() {
    if (!(await askConfirm(`Delete “${row!.name}”?`, { ok: "Delete", danger: true }))) return;
    if (type === "person" && !(await peopleMayGo(sb, [id]))) return;
    onClose();
    deleteLater(`Deleted ${row!.name}`, [id], () => deleteRecords(sb, type, [id]), onChanged);
  }
  const row = rec.data?.row;
  const deal = row && "pipeline_id" in row ? row : null;
  const person = row && !("pipeline_id" in row) ? row : null;
  const icon = type === "deal" ? <Handshake size={14} /> : <Users size={14} />;
  const stage = deal ? rec.data!.stages.find((s) => s.key === deal.stage) : undefined;
  const client = row?.companies ? (
    <>
      <Building />
      <Link href={`/clients/${row.companies.id}`} className="min-w-0 wrap-anywhere text-ink hover:underline">
        {row.companies.name}
      </Link>
    </>
  ) : null;
  const facts = deal
    ? [
        client,
        deal.monthly != null || deal.amount != null ? (
          <>
            <Banknote /> <span className="tabular-nums">{deal.monthly != null ? `${fmtMoney(deal.monthly, ws.currency)}/mo` : fmtMoney(deal.amount, ws.currency)}</span>
          </>
        ) : null,
        deal.close_date ? (
          <>
            <Calendar /> {day(deal.close_date)}
          </>
        ) : null,
        stage ? <Badge key="stage" tone={toneOfStage(stage, stage.position)}>{stage.name}</Badge> : null,
      ]
    : person
      ? [
          person.title ? (
            <>
              <Briefcase /> {person.title}
            </>
          ) : null,
          client,
          person.email ? (
            <>
              <Mail />
              <a href={`mailto:${person.email}`} className="wrap-anywhere hover:text-ink hover:underline">
                {person.email}
              </a>
            </>
          ) : null,
        ]
      : [];
  return (
    <Sheet open over peek onClose={onClose} label={row?.name ?? "Record"}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex min-h-12 shrink-0 items-center gap-1 border-b border-line px-3 py-1.5">
          <span className="flex size-6 shrink-0 items-center justify-center text-muted">{icon}</span>
          <span className="ml-1 min-w-0 flex-1 wrap-anywhere text-[13px] text-muted">{type === "deal" ? "Deals" : "People"}</span>
          {row ? <Menu label="More actions" icon={<MoreHorizontal size={16} />} items={[{ label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() }]} /> : null}
          <IconButton label="Close" align="end" onClick={onClose}>
            <X size={15} />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {rec.error ? (
            <div className="p-4">
              <ErrorNote message={rec.error} />
            </div>
          ) : null}
          {!row ? (
            rec.error ? null : <div className="p-4"><Loading shape="record" /></div>
          ) : (
            <>
              <RecordHead visual={person ? <Avatar label={person.name} size={44} /> : row.companies ? <CompanyLogo name={row.companies.name} size={44} /> : <RecordIcon>{icon}</RecordIcon>} title={row.name} facts={facts} />
              {deal ? (
                <div className="px-5 pb-4">
                  <StageBar stages={rec.data!.stages} current={moving ?? deal.stage} busy={moving} onPick={(k) => void moveTo(k)} />
                </div>
              ) : null}
              <div className="border-t border-line pb-4">
                <RecordFields
                  type={type}
                  row={row}
                  onSaved={saved}
                  links={
                    <>
                      <LinkField name="company_id" label="Client">
                        <RecordPicker plain sb={sb} wsId={ws.id} type="company" value={row.companies} onChange={(r) => void save("company_id", r?.id ?? null)} placeholder="None" />
                      </LinkField>
                      {deal ? (
                        <LinkField name="contact_id" label="Contact">
                          <RecordPicker plain sb={sb} wsId={ws.id} type="person" value={deal.contacts} onChange={(r) => void save("contact_id", r?.id ?? null)} placeholder="None" />
                        </LinkField>
                      ) : null}
                    </>
                  }
                  builtIn={
                    deal
                      ? [
                          { key: "name", label: "Name", type: "text", value: deal.name },
                          { key: "monthly", label: "Monthly fee", type: "currency", value: deal.monthly, money: true },
                          { key: "amount", label: "One-time", type: "currency", value: deal.amount, money: true },
                          { key: "close_date", label: "Close date", type: "date", value: deal.close_date },
                          { key: "next_step", label: "Next step", type: "text", value: deal.next_step },
                        ]
                      : [
                          { key: "name", label: "Name", type: "text", value: person!.name },
                          { key: "email", label: "Email", type: "email", value: person!.email },
                          { key: "phone", label: "Phone", type: "phone", value: person!.phone },
                          { key: "title", label: "Job title", type: "text", value: person!.title },
                        ]
                  }
                />
              </div>
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** A field that links to another record, laid out like the fields around it. */
export function LinkField({ name, label, icon, required, children }: { name: string; label: string; /** One picked for it. */ icon?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[132px_1fr] items-start gap-2 rounded-md px-2 py-0.5">
      <FieldLabel icon={<FieldIcon name={name} own={icon} />} required={required} className="pt-[7px]">
        {label}
      </FieldLabel>
      <div className="min-w-0 px-1">{children}</div>
    </div>
  );
}
