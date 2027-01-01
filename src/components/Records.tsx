"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import { askConfirm } from "./Dialogs";
import { Floating } from "./Floating";
import { Avatar, CompanyLogo, inputClass, quiet } from "./ui";
import { fmtDate } from "@/lib/format";

// Shared bits for screens that point at records: a picker, the team, and delete.

/** The three kinds of record. The database calls a client "company". */
export type RecordKind = "company" | "person" | "deal";
/** Everything the lists save and delete the same way. */
export type ListKind = RecordKind | "project" | "task";
export type RecordName = { id: string; name: string };

const TABLE: Record<RecordKind, string> = { company: "companies", person: "contacts", deal: "deals" };
/** Matches shown while typing. */
const MATCHES = 8;

/** Type to find a client or a person. With nothing typed it lists the newest. */
export function RecordPicker({ sb, wsId, type, value, onChange, placeholder, autoFocus = false, plain = false }: { sb: SupabaseClient; wsId: string; type: "company" | "person"; value: RecordName | null; onChange: (r: RecordName | null) => void; placeholder: string; autoFocus?: boolean; plain?: boolean }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<(RecordName & { more: string | null })[] | null>(null);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const needle = q.trim();

  useEffect(() => {
    if (!open) return;
    let live = true;
    const t = setTimeout(async () => {
      // % and _ are wildcards in a search, so a typed one is escaped.
      const named = (kind: string) => sb.from(TABLE[type]).select(`id, name, created_at, more:${kind}`).eq("workspace_id", wsId).ilike("name", `%${needle.replace(/[\\%_]/g, "\\$&")}%`).order("created_at", { ascending: false }).limit(MATCHES);
      // Archived clients stay out of it.
      const { data } = await (type === "company" ? named("domain").is("archived_at", null) : named("email"));
      if (!live) return;
      setFound(((data ?? []) as unknown as (RecordName & { more: string | null; created_at: string })[]).map((r) => ({ ...r, more: r.more ?? `Added ${fmtDate(r.created_at, { year: true })}` })));
      setAt(0);
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open, needle, sb, wsId, type]);

  const pick = (r: RecordName) => {
    onChange({ id: r.id, name: r.name });
    setQ("");
    setOpen(false);
  };
  const face = (name: string) => (type === "company" ? <CompanyLogo name={name} size={16} /> : <Avatar label={name} size={16} />);
  if (value)
    return (
      <span className="flex min-h-8 flex-wrap items-center gap-2 text-[13px]">
        {face(value.name)}
        <span className="min-w-0 wrap-anywhere">{value.name}</span>
        <button type="button" className="text-[12px] text-muted hover:text-ink" onClick={() => onChange(null)}>
          Change
        </button>
      </span>
    );
  return (
    <div ref={box}>
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !found?.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setAt((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(found[at]!);
          } else if (e.key === "Escape") {
            e.stopPropagation();
            setOpen(false);
          }
        }}
        role="combobox"
        aria-expanded={open}
        aria-controls="record-matches"
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        className={plain ? `${quiet} -ml-2` : inputClass}
      />
      {open && found ? (
        <Floating anchor={box} matchWidth id="record-matches" role="listbox" className="max-h-64 overflow-y-auto rounded-lg bg-panel p-1 shadow-pop">
          {found.map((r, i) => (
            <button key={r.id} type="button" role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)} className={`flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] hover:bg-hover ${i === at ? "bg-hover" : ""}`}>
              {face(r.name)}
              <span className="min-w-0 flex-1 wrap-anywhere">
                {r.name}
                {found.some((x) => x.id !== r.id && x.name.toLowerCase() === r.name.toLowerCase()) ? <span className="text-faint"> {r.more}</span> : null}
              </span>
            </button>
          ))}
          {found.length ? null : <p className="px-2 py-2 text-[12px] text-faint">No matches</p>}
        </Floating>
      ) : null}
    </div>
  );
}

export type TeamRow = { user_id: string | null; email: string; role: "owner" | "admin" | "member"; joined_at: string; pending: boolean; invite_id: string | null };

/** Teammates with an account, for owner columns. */
export async function loadTeam(sb: SupabaseClient, wsId: string) {
  const { data, error } = await sb.rpc("team", { p_ws: wsId });
  if (error) throw new Error(error.message);
  return ((data ?? []) as TeamRow[]).filter((m) => m.user_id).map((m) => ({ id: m.user_id!, email: m.email }));
}

/** Deletes records of one kind, 1,000 at a time. Throws when some couldn't go. */
export async function deleteRecords(sb: SupabaseClient, type: ListKind, ids: string[]) {
  let done = 0;
  for (let i = 0; i < ids.length; i += 1000) {
    const { data, error } = await sb.rpc("delete_records", { p_type: type, p_ids: ids.slice(i, i + 1000) });
    if (error) throw new Error(error.message);
    done += Number(data ?? 0);
  }
  if (done < ids.length) throw new Error("Some records were already deleted");
}

/** Asks first when one of these people receives an agency's invoices. Their emails then go to someone else of that client. */
export async function peopleMayGo(sb: SupabaseClient, ids: string[]): Promise<boolean> {
  const { data } = await sb.from("sales").select("number").in("contact_id", ids.slice(0, 200)).eq("status", "sent").is("stopped_at", null).or("repeat.not.is.null,failed_on.not.is.null").limit(6);
  if (!data?.length) return true;
  const which = data.slice(0, 5).map((s) => s.number).join(", ");
  return askConfirm("Delete an invoice recipient?", { body: `Invoice ${which}${data.length > 5 ? " and others" : ""} is sent to ${ids.length === 1 ? "this person" : "one of them"}. Future emails will go to another contact of the client.`, ok: "Delete", danger: true });
}

/** Takes clients out of the lists, or puts them back. Throws when one still has billing or an open payment. */
export async function archiveClients(sb: SupabaseClient, ids: string[], on: boolean) {
  const { error } = await sb.rpc("clients_archive", { p_ids: ids, p_on: on });
  if (error) throw new Error(error.message);
}
/** The clients among these who can't be deleted: a signed quote or contract, or a sent invoice, stays. */
export async function keptClients(sb: SupabaseClient, ids: string[]): Promise<RecordName[]> {
  const { data, error } = await sb.rpc("clients_kept", { p_ids: ids });
  if (error) throw new Error(error.message);
  return data as RecordName[];
}

/** Every row of a query, a page at a time: the database gives back at most 1,000 rows per call. */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const SIZE = 1000;
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + SIZE - 1);
    if (error) throw new Error(error.message);
    const part = data as T[];
    rows.push(...part);
    if (part.length < SIZE) return rows;
  }
}
