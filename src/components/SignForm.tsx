"use client";

import { useRef, useState } from "react";
import { Signature } from "./Icons";
import { SignatureBox, type Marks, type SignatureHandle } from "./SignatureBox";
import { Button, Checkbox, ErrorNote, Field, Input } from "./ui";
import { unprintable } from "@/lib/contracts/letters";
import { asksOf, KINDS, type Mark, type Placed, type Side } from "@/lib/contracts/place";

// What someone at the client fills in to sign: a quote, or a document of its own (docs/logic.md, section 24).

export const PAPER = "space-y-5 rounded-2xl bg-panel p-5 shadow-card sm:p-8";
export const HEAD = "flex items-center gap-2 text-[16px] font-semibold [&_svg]:size-4 [&_svg]:text-muted";

export type Signed = { name: string; mark: string; initials: string | null; fields: Record<string, string> };
export type Typing = { me: Mark; filled: Record<string, string> };
export const NOTHING: Typing = { me: { name: "", mark: null, initials: null }, filled: {} };

/** A field clicked in the contract leads to the box it's filled in. `root` is around the form. */
export function goToField(root: HTMLElement | null, what: string, named: boolean) {
  const at = root?.querySelector<HTMLElement>(what === "name" || (what === "signature" && !named) ? '[aria-label="Full name"]' : what === "signature" ? "[data-signature]" : `[data-ask="${CSS.escape(what)}"] input, [data-ask="${CSS.escape(what)}"] button`);
  at?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  at?.focus({ preventScroll: true });
}

/** `send` gives back what went wrong, or nothing. */
export function SignForm({ fields, side, agree, label, disabled, ready, beside, value, onChange, send, children }: { fields: Placed[]; side: Side; agree: string; label: string; disabled: boolean; ready: boolean; beside: boolean; value: Typing; onChange: (next: (t: Typing) => Typing) => void; send: (s: Signed) => Promise<string | null>; children: React.ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const signature = useRef<SignatureHandle>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { me, filled } = value;
  // What the contract asks them to write, besides the name, the date and the signature.
  const asks = asksOf(fields, side);
  // The PDF is the proof, and a few alphabets can't be printed in it.
  const odd = unprintable(me.name);
  const fill = (id: string, text: string) => {
    onChange((t) => ({ ...t, filled: { ...t.filled, [id]: text } }));
    setError("");
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const open = asks.find((f) => f.required && !filled[f.id]?.trim());
    if (open) {
      form.current?.querySelector<HTMLElement>(`[data-ask="${CSS.escape(open.id)}"] input`)?.focus();
      return setError(`${open.label || KINDS[open.kind].label} required`);
    }
    if (me.name.trim().length < 2) return setError("Full name required");
    if (!agreed) return setError("Agreement required");
    setBusy(true);
    setError("");
    const mine = await signature.current?.make();
    const failed = mine ? await send({ name: me.name, mark: mine.mark, initials: mine.initials, fields: filled }) : "Signature required";
    setBusy(false);
    if (failed) setError(failed);
  }
  return (
    <form ref={form} onSubmit={submit} className={`${PAPER} ${beside ? "sm:p-6 lg:sticky lg:top-20" : ""}`}>
      {children}
      {asks.map((f) => {
        const name = f.label || KINDS[f.kind].label;
        return (
          <div key={f.id} data-ask={f.id}>
            {f.kind === "checkbox" ? (
              <label className="flex cursor-pointer items-start gap-3 text-[14px]">
                <Checkbox className="mt-0.5" label={name} checked={filled[f.id] === "true"} disabled={disabled} onChange={(on) => fill(f.id, on ? "true" : "")} />
                <span className="min-w-0 flex-1 wrap-anywhere">{name}{f.required ? "" : " (optional)"}</span>
              </label>
            ) : (
              <Field label={`${name}${f.required ? "" : " (optional)"}`}>
                <Input aria-label={name} maxLength={500} disabled={disabled} className="!h-11 text-[16px]" value={filled[f.id] ?? ""} onChange={(e) => fill(f.id, e.target.value)} />
              </Field>
            )}
          </div>
        );
      })}
      <Field label="Full name">
        <Input aria-label="Full name" autoComplete="name" maxLength={200} disabled={disabled} className="!h-11 text-[16px]" value={me.name} onChange={(e) => { const name = e.target.value; onChange((t) => ({ ...t, me: { ...t.me, name } })); setError(""); }} />
      </Field>
      {odd ? <p className="text-[13px] text-muted">{odd} letters show as empty boxes in the signed PDF. If you can, please write your name in Latin letters.</p> : null}
      <div data-signature tabIndex={-1} className="scroll-m-20 rounded-md outline-offset-4">
        <SignatureBox ref={signature} name={me.name} disabled={disabled} onChange={(m: Marks | null) => { onChange((t) => ({ ...t, me: { ...t.me, mark: m?.mark ?? null, initials: m?.initials ?? null } })); if (m) setError(""); }} />
      </div>
      <label className="flex cursor-pointer items-start gap-3 text-[14px]">
        <Checkbox className="mt-0.5" checked={agreed} disabled={disabled} onChange={(on) => { setAgreed(on); setError(""); }} />
        <span className="min-w-0 flex-1 wrap-anywhere">{agree}</span>
      </label>
      {error ? <ErrorNote message={error} /> : null}
      <Button type="submit" busy={busy} disabled={disabled || !ready} className="w-full">
        <Signature size={14} /> {label}
      </Button>
    </form>
  );
}
