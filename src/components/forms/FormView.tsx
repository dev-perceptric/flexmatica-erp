"use client";

import { useEffect, useId, useRef, useState } from "react";
import { DateMenu } from "../CellPicker";
import { Calendar, Check, CircleAlert, Paperclip, Star, Trash, Upload } from "../Icons";
import { Loader } from "../Loader";
import { AgencyMark } from "../QuotePaper";
import { Select } from "../Select";
import type { Style } from "@/lib/brand";
import { fmtDay } from "@/lib/format";
import { MAX, OTHER, type Field } from "@/lib/forms/schema";
import { UPLOADS } from "@/lib/openForm";

// How a form looks, for the page visitors get and the one the builder edits. The look is in globals.css under .f-…

export type Files = { names: Record<string, string>; add: (files: File[]) => Promise<string[]> };

/** The form's own sheet, in the agency's style. `bare` leaves out the card, for a form inside someone's website. */
export function FormSheet({ style, bare = false, agency, logo, progress, children }: { style: Style; bare?: boolean; agency: string; logo: string | null | false; progress?: number | null; children: React.ReactNode }) {
  return (
    <div className="sheet f-sheet" data-style={style} data-bare={bare || undefined}>
      {progress != null ? <div className="f-progress" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><i style={{ transform: `scaleX(${progress})` }} /></div> : null}
      <div className="f-inner">
        {logo !== false ? <div className="f-mark"><AgencyMark name={agency} logo={logo} dark={style === "bold"} /></div> : null}
        {children}
      </div>
    </div>
  );
}

const TYPES: Partial<Record<Field["type"], React.InputHTMLAttributes<HTMLInputElement>>> = {
  email: { type: "email", autoComplete: "email", inputMode: "email" },
  phone: { type: "tel", autoComplete: "tel", inputMode: "tel" },
  url: { type: "text", autoComplete: "url", inputMode: "url", autoCapitalize: "none" },
  number: { type: "text", inputMode: "decimal" },
};
const FILL: Record<string, string> = { name: "name", company: "organization", title: "organization-title" };

/** One question with its answer, or a piece of text between them. */
export function Ask({ f, value, error, onChange, files, big = false }: { f: Field; value: unknown; error?: string; onChange: (v: unknown) => void; files?: Files; big?: boolean }) {
  const id = useId();
  if (f.type === "heading") return <h2 className="f-heading">{f.label || "Heading"}</h2>;
  if (f.type === "paragraph") return <p className="f-text">{f.label || "Text"}</p>;
  const group = f.type === "choice" || f.type === "multi" || f.type === "rating" || f.type === "file";
  const label = <>{f.label || "Untitled question"}{f.required ? <span aria-hidden className="f-star">*</span> : null}</>;
  const about = [f.help && `${id}h`, error && `${id}e`].filter(Boolean).join(" ") || undefined;
  const say = { id, "aria-invalid": Boolean(error) || undefined, "aria-describedby": about, "aria-required": f.required || undefined };
  const box = (
    <>
      {f.type === "checkbox" ? null : group ? <legend className="f-label" data-big={big || undefined}>{label}</legend> : <label htmlFor={id} className="f-label" data-big={big || undefined}>{label}</label>}
      {f.help && f.type !== "checkbox" ? <p id={`${id}h`} className="f-help">{f.help}</p> : null}
      <Control f={f} value={value} onChange={onChange} files={files} say={say} label={label} />
      {f.help && f.type === "checkbox" ? <p id={`${id}h`} className="f-help">{f.help}</p> : null}
      {error ? <p id={`${id}e`} role="alert" className="f-error rise"><CircleAlert size={14} /> {error}</p> : null}
    </>
  );
  return group ? <fieldset className="f-q" data-q={f.id} aria-describedby={about}>{box}</fieldset> : <div className="f-q" data-q={f.id}>{box}</div>;
}

type Say = { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string; "aria-required"?: boolean };
function Control({ f, value, onChange, files, say, label }: { f: Field; value: unknown; onChange: (v: unknown) => void; files?: Files; say: Say; label: React.ReactNode }) {
  const words = typeof value === "string" ? value : "";
  switch (f.type) {
    case "textarea":
      return <textarea {...say} rows={3} maxLength={5000} value={words} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} className="f-box f-area" />;
    case "checkbox":
      return <Pick kind="checkbox" say={say} on={value === true} onPick={() => onChange(value !== true)}>{label}</Pick>;
    case "choice": case "multi":
      return <Choices f={f} value={value} onChange={onChange} say={say} />;
    case "dropdown": {
      const other = words.startsWith(OTHER);
      return (
        <>
          <Select className="f-box f-select" ariaLabel={f.label || "Choice"} placeholder={f.placeholder || "Select"} value={other ? OTHER : words} onChange={(v) => onChange(v)} options={[...f.options.map((o) => ({ value: o.id, label: o.label || "Choice" })), ...(f.other ? [{ value: OTHER, label: "Other" }] : [])]} />
          {other ? <OtherBox value={words} onChange={onChange} /> : null}
        </>
      );
    }
    case "date":
      return <DateBox label={f.label} value={words} placeholder={f.placeholder} onChange={onChange} say={say} />;
    case "rating": {
      const most = Math.min(10, Math.max(2, f.max ?? 5));
      return (
        <div className="f-stars">
          {Array.from({ length: most }, (_, i) => (
            <label key={i} data-on={Number(words) > i || undefined}>
              <input type="radio" name={say.id} className="f-native" checked={Number(words) === i + 1} onChange={() => onChange(String(i + 1))} aria-label={`${i + 1} of ${most}`} />
              <Star size={26} />
            </label>
          ))}
        </div>
      );
    }
    case "file":
      return <FileBox value={value} onChange={onChange} files={files} />;
    default:
      return <input type="text" {...TYPES[f.type]} {...say} {...(f.save && FILL[f.save] ? { autoComplete: FILL[f.save] } : {})} maxLength={1000} value={words} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} className="f-box" />;
  }
}

function Pick({ kind, name, say, on, onPick, children }: { kind: "radio" | "checkbox"; name?: string; say?: Say; on: boolean; onPick: () => void; children: React.ReactNode }) {
  return (
    <label className="f-choice" data-kind-of={kind}>
      <input type={kind} name={name} {...say} className="f-native" checked={on} onChange={onPick} />
      <span aria-hidden className="f-tick">{kind === "checkbox" ? <Check size={12} /> : null}</span>
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </label>
  );
}

function Choices({ f, value, onChange, say }: { f: Field; value: unknown; onChange: (v: unknown) => void; say: Say }) {
  const many = f.type === "multi";
  const picked = many ? (Array.isArray(value) ? (value as string[]) : []) : typeof value === "string" && value ? [value] : [];
  const other = picked.find((x) => x.startsWith(OTHER));
  const toggle = (id: string) => {
    const on = id === OTHER ? other !== undefined : picked.includes(id);
    if (many) return onChange(on ? picked.filter((x) => x !== id && !(id === OTHER && x.startsWith(OTHER))) : [...picked, id]);
    onChange(id);
  };
  const short = f.options.every((o) => o.label.length <= 26);
  return (
    <>
      <div className="f-choices" data-two={(short && f.options.length > 2) || undefined}>
        {f.options.map((o) => <Pick key={o.id} kind={many ? "checkbox" : "radio"} name={say.id} on={picked.includes(o.id)} onPick={() => toggle(o.id)}>{o.label || "Choice"}</Pick>)}
        {f.other ? <Pick kind={many ? "checkbox" : "radio"} name={say.id} on={other !== undefined} onPick={() => toggle(OTHER)}>Other</Pick> : null}
      </div>
      {other !== undefined ? <OtherBox value={other} onChange={(v) => onChange(many ? picked.map((x) => (x.startsWith(OTHER) ? v : x)) : v)} /> : null}
    </>
  );
}
const OtherBox = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <input type="text" aria-label="Other" autoFocus={value === OTHER} maxLength={200} placeholder="Other" value={value.slice(OTHER.length)} onChange={(e) => onChange(OTHER + e.target.value)} className="f-box rise mt-2" />
);

function DateBox({ label, value, placeholder, onChange, say }: { label: string; value: string; placeholder: string; onChange: (v: unknown) => void; say: Say }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); button.current?.focus(); };
  return (
    <>
      <button ref={button} type="button" id={say.id} aria-describedby={say["aria-describedby"]} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="f-box f-select flex items-center justify-between gap-2 text-left">
        <span className={value ? "" : "f-faint"}>{value ? fmtDay(value, { year: true }) : placeholder || "Select a date"}</span>
        <Calendar size={16} className="f-faint" />
      </button>
      {open ? <DateMenu anchor={button} label={label || "Date"} value={value || null} onPick={(d) => { onChange(d ? d.slice(0, 10) : ""); close(); }} onClose={() => setOpen(false)} onTab={close} /> : null}
    </>
  );
}

function FileBox({ value, onChange, files }: { value: unknown; onChange: (v: unknown) => void; files?: Files }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const ids = Array.isArray(value) ? (value as string[]) : [];
  const now = useRef(ids);
  useEffect(() => {
    now.current = ids;
  });
  async function add(list: File[]) {
    if (!files || busy || !list.length) return;
    setError("");
    if (list.length + ids.length > MAX.files) return setError(`Up to ${MAX.files} files`);
    if (list.some((f) => f.size > MAX.bytes)) return setError("Files can be up to 10 MB");
    setBusy(true);
    try {
      const more = await files.add(list);
      onChange([...now.current, ...more]);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <>
      <button type="button" className="f-drop" data-over={over || undefined} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); }}>
        {busy ? <Loader size={4} /> : <Upload size={16} />} {busy ? "Uploading" : "Choose files"} <span className="f-faint">10 MB each</span>
      </button>
      <input ref={input} type="file" multiple accept={UPLOADS.join(",")} aria-label="Files" tabIndex={-1} className="hidden" onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
      {ids.length ? (
        <ul className="mt-2 space-y-1">
          {ids.map((k) => (
            <li key={k} className="f-file rise">
              <Paperclip size={14} /> <span className="min-w-0 flex-1 wrap-anywhere">{files?.names[k] ?? "File"}</span>
              <button type="button" aria-label={`Remove ${files?.names[k] ?? "file"}`} onClick={() => onChange(ids.filter((x) => x !== k))}><Trash size={14} /></button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p role="alert" className="f-error rise"><CircleAlert size={14} /> {error}</p> : null}
    </>
  );
}

/** Which questions share a line: two halves in a row. */
export const rowsOf = (fields: Field[]) => fields.reduce<Field[][]>((rows, f) => { const last = rows.at(-1); if (f.half && last?.length === 1 && last[0]!.half) last.push(f); else rows.push([f]); return rows; }, []);
