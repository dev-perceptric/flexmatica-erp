"use client";

import { useEffect, useRef, useState } from "react";
import { Percent } from "../Icons";
import { askConfirm } from "../Dialogs";
import { announceChange, Property, quiet, useApp } from "../ui";
import { notify } from "../Undo";
import { mergeDraft } from "@/lib/draft";
import { fromBp, toBp } from "@/lib/quotes";
import { plainError, withRetry } from "@/lib/retry";

/** How long after the last key a draft is saved. */
const PAUSE = 600;
type Saving = "" | "saving" | "saved" | "failed";

/** What each field is called when two people changed it. */
const WORDS: Record<string, string> = { contact_id: "Signatory", second_id: "Second signatory", company_id: "Client", title: "Title", intro: "Introduction", lines: "Services", packages: "Packages", plan: "Payment plan", tax_bp: "Tax", starts: "Billing start", min_months: "Minimum term", yearly_bp: "Yearly increase", expires_on: "Expiry date", proposal: "Proposal", contract_id: "Contract", project_to: "Project", project_id: "Project", changes: "What changed", name: "Name", body: "Contract text", fields: "Contract fields", repeat: "Repeat", due_days: "Payment period", note: "Note" };

/** A draft that saves itself while it's written. `patch` changes it on screen at once and in the database a moment later.
 *  `flush` saves now, and says whether everything is in.
 *  Each save names the version it was made on (`updated_at`), so it never lands on top of one it hasn't seen. When someone
 *  else saved in between, their other fields are taken over, and a field both changed is for the person here to settle:
 *  what they don't pick can be brought back. `first` may be loaded again at any time, and newer values join in the same way.
 *  Start it from a fresh load (`useLoad`'s `fresh`), never from a remembered screen. */
export function useDraft<T extends { id: string; updated_at: string }, D extends object>(first: T, table: "quotes" | "sales" | "agreements", keys: readonly (keyof D & string)[], noun: string, { reload, onSaved }: { reload: () => void; onSaved: (part: Partial<D> & { updated_at: string }) => void }) {
  const { sb } = useApp();
  const [q, setQ] = useState(first);
  const [state, setState] = useState<Saving>("");
  // What's in the database as far as this screen knows.
  const base = useRef<Partial<D> & { updated_at: string }>(only(first));
  // What isn't in it yet, saved one after another so an older save never lands on a newer one.
  const waiting = useRef<Partial<D>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const line = useRef<Promise<boolean>>(Promise.resolve(true));
  function only(row: object): Partial<D> & { updated_at: string } {
    const r = row as Record<string, unknown>;
    return Object.fromEntries(["updated_at", ...keys].map((k) => [k, r[k]])) as Partial<D> & { updated_at: string };
  }
  /** Shows what someone else changed, except where there's something newer here. */
  const take = (now: Partial<D>) => setQ((old) => ({ ...old, ...Object.fromEntries(Object.entries(now).filter(([k]) => !(k in waiting.current))) }));

  /** Both changed the same fields. What isn't picked stays within reach. */
  async function settle(clash: (keyof D & string)[], mine: Partial<D>, now: Partial<D>): Promise<Partial<D>> {
    const pick = (from: Partial<D>) => Object.fromEntries(clash.map((k) => [k, from[k]])) as Partial<D>;
    const names = [...new Set(clash.map((k) => WORDS[k] ?? k))].join(", ");
    const keep = !(await askConfirm(`Changed by a team member: ${names}`, { body: `Someone else saved this ${noun} while you were editing it.`, ok: "Use their version", cancel: "Keep mine" }));
    const [other, label] = keep ? [pick(now), "Use theirs"] : [pick(mine), "Use mine"];
    notify(keep ? "Your version is kept" : "Their version is loaded", { label, run: () => patch(other) });
    if (keep) return mine;
    for (const k of clash) delete waiting.current[k];
    take(pick(now));
    return Object.fromEntries(Object.entries(mine).filter(([k]) => !(clash as string[]).includes(k))) as Partial<D>;
  }

  function flush(): Promise<boolean> {
    clearTimeout(timer.current);
    line.current = line.current.then(async () => {
      let part = waiting.current;
      if (!Object.keys(part).length) return true;
      waiting.current = {};
      setState("saving");
      const failed = (message: string | null) => {
        // Newer typing wins over what failed; both go with the next try.
        waiting.current = { ...part, ...waiting.current };
        setState("failed");
        if (message !== null) notify(plainError(message, `Couldn't save the ${noun}`), { label: "Retry", run: () => void flush() });
        else notify(`${noun[0]!.toUpperCase()}${noun.slice(1)} already sent or deleted by a team member`, { label: "Reload", run: reload });
        return false;
      };
      let taken: Partial<D> = {};
      while (Object.keys(part).length) {
        const { data: rows, error } = await withRetry(() => sb.from(table).update(part as object).eq("id", first.id).eq("updated_at", base.current.updated_at).select("updated_at"));
        if (error) return failed(error.message);
        if (rows?.length) {
          base.current = { ...base.current, ...part, updated_at: rows[0]!.updated_at as string };
          break;
        }
        // Someone saved it after this screen read it, or it isn't a draft any more.
        const { data: row, error: lost } = await withRetry(() => sb.from(table).select(["status", "updated_at", ...keys].join(", ")).eq("id", first.id).maybeSingle());
        if (lost) return failed(lost.message);
        if (!row || (row as unknown as { status: string }).status !== "draft") return failed(null);
        const now = only(row);
        const { updated_at, ...fields } = now;
        const m = mergeDraft<D>(base.current, fields as Partial<D>, part);
        base.current = { ...now, updated_at };
        taken = { ...taken, ...m.theirs };
        take(m.theirs);
        part = m.clash.length ? await settle(m.clash, m.mine, now) : m.mine;
      }
      onSaved({ ...taken, ...base.current });
      if (!Object.keys(waiting.current).length) setState("saved");
      return true;
    });
    return line.current;
  }
  const latest = useRef(flush);
  useEffect(() => {
    latest.current = flush;
  });
  useEffect(() => {
    const leave = () => void latest.current();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      // The next screen may have loaded before this save landed, so it looks again.
      const late = Object.keys(waiting.current).length > 0;
      void latest.current().then((ok) => ok && late && announceChange());
    };
  }, []);
  // Loaded again, after a teammate's change for instance. Two changes of one field are settled when this one is saved.
  const join = useRef<(row: T) => void>(() => {});
  useEffect(() => {
    join.current = (row) => {
      line.current = line.current.then((ok) => {
        if (!(row.updated_at > base.current.updated_at)) return ok;
        const { updated_at, ...fields } = only(row);
        const m = mergeDraft<D>(base.current, fields as Partial<D>, waiting.current);
        if (m.clash.length) return ok;
        base.current = { ...only(row), updated_at };
        take(m.theirs);
        return ok;
      });
    };
  });
  useEffect(() => join.current(first), [first]);

  function patch(part: Partial<D>) {
    setQ((now) => ({ ...now, ...part }));
    waiting.current = { ...waiting.current, ...part };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), PAUSE);
  }
  /** Saves, and says whether what's on screen is what's saved, so nobody sends a teammate's change they haven't seen. */
  async function settled(): Promise<boolean> {
    if (!(await flush())) return false;
    const { data: row, error } = await withRetry(() => sb.from(table).select("updated_at").eq("id", first.id).maybeSingle());
    if (error) notify(plainError(error.message));
    else if (row?.updated_at === base.current.updated_at) return true;
    else notify(`A team member changed this ${noun}. Please review it before you send it.`);
    reload();
    return false;
  }
  /** Forgets what isn't saved, before the draft is deleted. */
  const drop = () => {
    waiting.current = {};
  };
  return { q, state, flush, settled, patch, drop };
}

/** A client's people with the ones added here, which a load from before doesn't have yet. */
export function usePeople<P extends { id: string }>(loaded: P[]): [P[], (p: P) => void] {
  const [added, setAdded] = useState<P[]>([]);
  return [[...loaded, ...added.filter((a) => !loaded.some((p) => p.id === a.id))], (p) => setAdded((now) => [...now, p])];
}

export const SaveState = ({ state }: { state: Saving }) => (
  <span role="status" className="text-[12px] text-faint">
    {{ "": "", saving: "Saving", saved: "Saved", failed: "Not saved" }[state]}
  </span>
);

/** The tax rate: with its sign while it's read, a plain number while it's typed. */
/** `mixed`: the services have rates of their own. One typed here then counts for all. */
export const TaxRow = (p: { bp: number; mixed?: boolean; onChange: (bp: number) => void }) => <PercentRow icon={<Percent />} label="Tax" none="0%" most={10_000} {...p} />;

/** A percentage in a list of terms. `most` is in hundredths of a percent. */
export function PercentRow({ icon, label, none, most, bp, mixed = false, onChange }: { icon: React.ReactNode; label: string; none: string; most: number; bp: number; mixed?: boolean; onChange: (bp: number) => void }) {
  const read = (t: string) => { const to = toBp(t); return to !== null && to <= most ? to : null; };
  const [text, setText] = useState<string | null>(null);
  return (
    <Property icon={icon} label={label} error={text !== null && read(text) === null ? `Number from 0 to ${most / 100}` : undefined}>
      <input
        aria-label={label}
        inputMode="decimal"
        placeholder={mixed ? "Different rates" : none}
        className={`${quiet} tabular-nums`}
        value={text ?? (bp && !mixed ? `${fromBp(bp)}%` : "")}
        onFocus={() => setText(bp && !mixed ? fromBp(bp) : "")}
        onChange={(e) => {
          setText(e.target.value);
          const to = read(e.target.value);
          if (to !== null) onChange(to);
        }}
        onBlur={() => setText(null)}
      />
    </Property>
  );
}
