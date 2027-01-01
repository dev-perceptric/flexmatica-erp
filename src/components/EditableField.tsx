"use client";

import { Select } from "./Select";
import { useRef, useState } from "react";
import { Check } from "./Icons";
import { asList, fieldText, isListType, parseInput, type FieldConfig, type FieldType, type FieldValue, isCalculatedType, valueType } from "@/lib/fieldTypes";
import { siteLink } from "@/lib/site";
import { ChoiceTag, ListValues, RichText, Stars } from "./FieldBits";
import { FieldIcon, FieldLabel } from "./FieldIcon";
import { Loader } from "./Loader";
import { areaClass, Checkbox, inputClass } from "./ui";

export type { FieldType } from "@/lib/fieldTypes";
export type Source = { source: "user" | "sync" | "import" | "ai" | "rule"; at?: string } | null;
type Value = FieldValue;

const SOURCE_LABEL = { user: "You", sync: "Sync", import: "Import", ai: "Imported", rule: "Rule" } as const;
const SOURCE_TONE = { user: "text-faint", sync: "text-faint", import: "text-faint", ai: "text-brand", rule: "text-faint" } as const;
const TEXTY: FieldType[] = ["text", "long_text", "rich_text", "address"];
/** What a value that doesn't parse is missing, in one short line. */
const NEEDS: Partial<Record<FieldType, string>> = {
  number: "Enter a number",
  currency: "Enter a number",
  percent: "Enter a number",
  rating: "Enter a number",
  email: "Enter an email",
  emails: "Enter an email",
  url: "Enter a link",
  links: "Enter a link",
  phone: "Enter a phone number",
  phones: "Enter a phone number",
  date: "Enter a date",
  datetime: "Enter a date",
  json: "Enter valid JSON",
};
const tag = "inline-flex h-[22px] max-w-48 items-center gap-1 rounded-sm border border-line bg-panel px-1.5 text-[12px] font-medium";

/** One field on a record page: click to edit, Enter or click away to save, Esc to cancel. */
export function EditableField(props: Parameters<typeof Field>[0]) {
  // Formula and rollup fields show what they return and are never edited (063).
  const calc = isCalculatedType(props.type);
  return <Field {...props} iconType={props.type} type={calc ? valueType(props.type, props.config) : props.type} readOnly={props.readOnly || calc} />;
}

function Field({
  label,
  type,
  value,
  options = [],
  people = [],
  source,
  readOnly = false,
  format,
  wrap = false,
  config,
  required = false,
  fieldKey,
  object,
  icon,
  iconType,
  read,
  onSave,
}: {
  label: string;
  /** The field's key and what kind of record it's on, for its icon. Without them the icon says the type. */
  fieldKey?: string;
  object?: string;
  /** The icon picked for this field in the Data model. */
  icon?: string | null;
  /** The type as it was set up, for the icon of a calculated field. */
  iconType?: FieldType;
  type: FieldType;
  value: Value;
  options?: string[];
  /** Teammates, for teammate fields. */
  people?: { value: string; label: string }[];
  source?: Source;
  readOnly?: boolean;
  format?: (v: string) => string;
  /** Show long values in full on several lines. */
  wrap?: boolean;
  /** The field's settings: currency, decimals, date display, stars, choice colors. */
  config?: FieldConfig | null;
  /** Reads what's typed in a field with rules of its own, like a website. Undefined when it doesn't fit. */
  read?: (text: string) => Value | undefined;
  /** Marks the label and refuses an empty value. */
  required?: boolean;
  /** Resolves false (or throws) when the value wasn't saved; the field then goes back and opens again. */
  onSave: (v: Value) => Promise<boolean | void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [was, setWas] = useState("");
  /** Why the value can't be saved, in one short line; empty when it's fine. */
  const [bad, setBad] = useState("");
  // The value being saved shows in place of the old one until the record comes back with it (or 4 seconds pass).
  const [pending, setPending] = useState<{ v: Value; from: string; saving: boolean } | null>(null);
  // The value that didn't save, to open the choices with again.
  const [failed, setFailed] = useState<Value | undefined>(undefined);
  const [done, setDone] = useState(false);
  const timers = useRef<{ done?: ReturnType<typeof setTimeout>; hold?: ReturnType<typeof setTimeout> }>({});
  const valueKey = JSON.stringify(value ?? null);
  const held = pending && pending.from === valueKey ? pending : null;
  const current = held ? held.v : value;
  const busy = Boolean(held?.saving);

  async function commit(next: Value, typed?: string) {
    setEditing(false);
    setBad("");
    setFailed(undefined);
    if (JSON.stringify(next ?? null) === valueKey) return;
    clearTimeout(timers.current.hold);
    setPending({ v: next, from: valueKey, saving: true });
    let ok = false;
    try {
      ok = (await onSave(next)) !== false;
    } catch {
      ok = false;
    }
    if (!ok) {
      // Back to what's saved, and the editor opens again with what was typed.
      setPending(null);
      if (typed !== undefined) {
        setDraft(typed);
        setBad("Not saved");
        setEditing(true);
      } else if (type === "multi_select") {
        setFailed(next);
        setBad("Not saved");
        setEditing(true);
      }
      return;
    }
    setPending({ v: next, from: valueKey, saving: false });
    timers.current.hold = setTimeout(() => setPending(null), 4000);
    clearTimeout(timers.current.done);
    setDone(true);
    timers.current.done = setTimeout(() => setDone(false), 1200);
  }
  function saveText(raw: string) {
    // What nobody changed isn't read again: 12.345 stays 12.345. A failed save is tried again as typed.
    if (raw === was && !bad) return cancel();
    const parsed = read ? read(raw) : TEXTY.includes(type) ? (raw.trim() ? raw : null) : parseInput(type, raw, config);
    if (parsed === null && required) return setBad("Required");
    if (parsed === undefined) return setBad(NEEDS[type] ?? "Check this value");
    void commit(parsed, raw);
  }
  function start() {
    if (readOnly || busy) return;
    const v = current;
    const text =
      v === null || v === undefined
        ? ""
        : type === "datetime" && typeof v === "string"
          ? toLocalInput(v)
          : Array.isArray(v)
            ? v.join(", ")
            : String(v);
    setDraft(text);
    setWas(text);
    setBad("");
    setFailed(undefined);
    setEditing(true);
  }
  function cancel() {
    setBad("");
    setFailed(undefined);
    setEditing(false);
  }

  const name = (id: string) => (type === "user" ? people.find((p) => p.value === id)?.label : undefined);
  const raw = fieldText(type, current, name, config);
  const shown = raw && format ? format(raw) : raw;

  let body: React.ReactNode;
  if (editing && (type === "select" || type === "user")) {
    const choices = type === "user" ? people : options.map((o) => ({ value: o, label: format ? format(o) : o }));
    body = <Select autoOpen className={inputClass} value={typeof current === "string" ? current : ""} onChange={(v) => void commit(v || null)} onClose={() => setEditing(false)} ariaLabel={label} options={[{ value: "", label: "Empty" }, ...choices]} />;
  } else if (editing && type === "multi_select") {
    body = <ChoicePicker options={options} value={asList(failed !== undefined ? failed : current)} format={format} onDone={(v) => void commit(v.length ? v : null)} onCancel={cancel} />;
  } else if (editing && (type === "long_text" || type === "rich_text" || type === "address" || type === "json" || (isListType(type) && type !== "files"))) {
    body = (
      <textarea
        autoFocus
        rows={type === "rich_text" || type === "json" ? 6 : isListType(type) ? 3 : 4}
        placeholder={isListType(type) ? "One per line, or split by commas" : undefined}
        aria-invalid={bad ? true : undefined}
        aria-label={label}
        className={`${areaClass} ${type === "json" ? "font-mono text-[12px]" : ""}`}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setBad("");
        }}
        onBlur={() => saveText(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveText(draft);
          if (e.key === "Escape") { e.preventDefault(); cancel(); }
        }}
      />
    );
  } else if (editing) {
    body = (
      <input
        autoFocus
        aria-label={label}
        className={inputClass}
        type={type === "date" ? "date" : type === "datetime" ? "datetime-local" : type === "email" ? "email" : type === "phone" ? "tel" : "text"}
        inputMode={type === "number" || type === "currency" || type === "percent" ? "decimal" : undefined}
        aria-invalid={bad ? true : undefined}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setBad("");
        }}
        onBlur={() => saveText(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") saveText(draft);
          if (e.key === "Escape") { e.preventDefault(); cancel(); }
        }}
      />
    );
  } else if (type === "rating") {
    body = <Stars value={typeof current === "number" ? current : null} max={config?.max ?? 5} label={label} onChange={readOnly || busy ? undefined : (n) => void commit(n)} />;
  } else if ((isListType(type) && type !== "multi_select" && type !== "user" && type !== "files") || type === "rich_text" || type === "json") {
    const empty = current === null || current === undefined || current === "" || (Array.isArray(current) && !current.length);
    body = (
      <button type="button" aria-label={empty ? `${label}: Empty` : undefined} disabled={readOnly} onClick={start} className={`block min-w-0 flex-1 rounded px-1 py-0.5 text-left ${readOnly ? "cursor-default" : "cursor-text"}`}>
        {empty ? (
          <span className="text-[13px] text-faint">{readOnly ? "—" : "Empty"}</span>
        ) : type === "rich_text" ? (
          <RichText text={String(current)} />
        ) : type === "json" ? (
          <code className="block wrap-anywhere font-mono text-[12px] text-body">{String(current)}</code>
        ) : (
          <ListValues type={type} value={current} max={wrap ? 20 : 3} />
        )}
      </button>
    );
  } else if (type === "select" && config?.colors && typeof current === "string" && current) {
    body = (
      <button type="button" aria-label={`${label}: ${current}`} disabled={readOnly} onClick={start} className="min-w-0 flex-1 rounded px-1 py-0.5 text-left">
        <ChoiceTag value={current} config={config} />
      </button>
    );
  } else if (type === "checkbox") {
    body = <Checkbox checked={Boolean(current)} disabled={readOnly || busy} onChange={(v) => void commit(v)} label={label} />;
  } else if (type === "multi_select") {
    const items = asList(current);
    body = (
      <button type="button" aria-label={items.length ? undefined : `${label}: Empty`} disabled={readOnly} onClick={start} className={`flex min-w-0 flex-1 flex-wrap items-center gap-1 rounded px-1 py-0.5 text-left ${readOnly ? "cursor-default" : "cursor-pointer"}`}>
        {items.length ? (
          items.map((id) =>
            config?.colors?.[id] ? (
              <ChoiceTag key={id} value={id} config={config} />
            ) : (
              <span key={id} className={tag}>
                <span className="wrap-anywhere">{format ? format(id) : id}</span>
              </span>
            ),
          )
        ) : (
          <span className="text-[13px] text-faint">{readOnly ? "—" : "Empty"}</span>
        )}
      </button>
    );
  } else {
    const v = current;
    const href = shown && type === "url" ? siteLink(String(v)) : shown && type === "email" ? `mailto:${v}` : shown && type === "phone" ? `tel:${String(v).replace(/[^\d+]/g, "")}` : shown && type === "address" ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(v))}` : null;
    body = (
      <button
        type="button"
        disabled={readOnly}
        onClick={start}
        className={`min-w-0 flex-1 rounded px-1 py-0.5 text-left text-[13px] ${wrap || type === "long_text" ? "break-words whitespace-pre-wrap" : "wrap-anywhere"} ${readOnly ? "cursor-default" : "cursor-text"} ${shown ? "text-ink" : "text-faint"}`}
      >
        {href ? (
          <a href={href} target={type === "url" || type === "address" ? "_blank" : undefined} rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-brand hover:underline">
            {shown}
          </a>
        ) : (
          (shown ?? (readOnly ? "—" : "Empty"))
        )}
      </button>
    );
  }

  return (
    <div className={`group grid gap-2 rounded-md px-2 py-1 hover:bg-hover ${wrap ? "grid-cols-[132px_1fr] items-start" : "grid-cols-[112px_1fr] items-center"}`}>
      <FieldLabel icon={<FieldIcon name={fieldKey} own={icon} object={object} type={iconType ?? type} />} required={required} className={wrap ? "pt-1" : ""}>
        {label}
      </FieldLabel>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          {body}
          {busy ? (
            <Loader size={3} className="shrink-0 text-faint" />
          ) : done ? (
            <Check size={13} className="draw-check shrink-0 text-signal" />
          ) : source && !editing ? (
            <span className={`shrink-0 text-[12px] ${SOURCE_TONE[source.source]}`}>{SOURCE_LABEL[source.source]}</span>
          ) : null}
        </div>
        {bad ? <p className="mt-1 px-1 text-[12px] text-danger">{bad}</p> : null}
      </div>
    </div>
  );
}

/** An ISO time as the value a datetime-local input wants, in the viewer's own time zone. */
export function toLocalInput(iso: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Tick any number of choices, then Done. */
export function ChoicePicker({ options, value, format, onDone, onCancel }: { options: string[]; value: string[]; format?: (v: string) => string; onDone: (v: string[]) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState<string[]>(value);
  return (
    <div className="w-full rounded-lg bg-panel p-1.5 shadow-pop">
      <div className="flex flex-wrap gap-1">
        {options.map((o) => {
          const on = picked.includes(o);
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => setPicked(on ? picked.filter((x) => x !== o) : [...picked, o])}
              className={`${tag} ${on ? "border-brand bg-brand-soft text-brand" : "text-body hover:border-line-strong"}`}
            >
              {on ? <Check size={11} /> : null}
              {format ? format(o) : o}
            </button>
          );
        })}
        {!options.length ? <span className="px-1 text-[12px] text-faint">Add choices on the Fields page.</span> : null}
      </div>
      <div className="mt-1.5 flex justify-end gap-1">
        <button type="button" onClick={onCancel} className="h-7 rounded-md px-2 text-[12px] text-muted hover:bg-hover hover:text-ink">
          Cancel
        </button>
        <button type="button" onClick={() => onDone(picked)} className="h-7 rounded-round bg-brand shadow-primary px-2.5 text-[12px] font-medium text-white hover:bg-brand-hover">
          Done
        </button>
      </div>
    </div>
  );
}
