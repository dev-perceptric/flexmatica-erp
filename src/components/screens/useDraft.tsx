"use client";

import { useEffect, useRef, useState } from "react";
import { Percent } from "../Icons";
import { announceChange, Property, quiet } from "../ui";
import { notify } from "../Undo";
import { fromBp, toBp } from "@/lib/quotes";
import { plainError, withRetry } from "@/lib/retry";

/** How long after the last key a draft is saved. */
const PAUSE = 600;
type Saving = "" | "saving" | "saved" | "failed";

/** A quote or an invoice that saves itself while it's written. `patch` changes it on screen at once and in the database a
 *  moment later. `flush` saves now, and says whether everything is in. */
export function useDraft<T, D extends object>(first: T, save: (part: Partial<D>) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>, noun: string, { reload, onSaved }: { reload: () => void; onSaved: (part: Partial<D>) => void }) {
  const [q, setQ] = useState(first);
  const [state, setState] = useState<Saving>("");
  // What isn't in the database yet, saved one after another so an older save never lands on a newer one.
  const waiting = useRef<Partial<D>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const line = useRef<Promise<boolean>>(Promise.resolve(true));

  function flush(): Promise<boolean> {
    clearTimeout(timer.current);
    line.current = line.current.then(async () => {
      const part = waiting.current;
      if (!Object.keys(part).length) return true;
      waiting.current = {};
      setState("saving");
      const { data: rows, error } = await withRetry(() => save(part));
      if (error || !rows?.length) {
        // Newer typing wins over what failed; both go with the next try.
        waiting.current = { ...part, ...waiting.current };
        setState("failed");
        if (error) notify(plainError(error.message, `Couldn't save the ${noun}`), { label: "Retry", run: () => void flush() });
        else notify(`${noun[0]!.toUpperCase()}${noun.slice(1)} already sent or deleted by a team member`, { label: "Reload", run: reload });
        return false;
      }
      onSaved(part);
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

  function patch(part: Partial<D>) {
    setQ((now) => ({ ...now, ...part }));
    waiting.current = { ...waiting.current, ...part };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), PAUSE);
  }
  /** Forgets what isn't saved, before the draft is deleted. */
  const drop = () => {
    waiting.current = {};
  };
  return { q, state, flush, patch, drop };
}

export const SaveState = ({ state }: { state: Saving }) => (
  <span role="status" className="text-[12px] text-faint">
    {{ "": "", saving: "Saving", saved: "Saved", failed: "Not saved" }[state]}
  </span>
);

/** The tax rate: with its sign while it's read, a plain number while it's typed. */
export const TaxRow = (p: { bp: number; onChange: (bp: number) => void }) => <PercentRow icon={<Percent />} label="Tax" none="0%" most={10_000} {...p} />;

/** A percentage in a list of terms. `most` is in hundredths of a percent. */
export function PercentRow({ icon, label, none, most, bp, onChange }: { icon: React.ReactNode; label: string; none: string; most: number; bp: number; onChange: (bp: number) => void }) {
  const read = (t: string) => { const to = toBp(t); return to !== null && to <= most ? to : null; };
  const [text, setText] = useState<string | null>(null);
  return (
    <Property icon={icon} label={label} error={text !== null && read(text) === null ? `Number from 0 to ${most / 100}` : undefined}>
      <input
        aria-label={label}
        inputMode="decimal"
        placeholder={none}
        className={`${quiet} tabular-nums`}
        value={text ?? (bp ? `${fromBp(bp)}%` : "")}
        onFocus={() => setText(bp ? fromBp(bp) : "")}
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
