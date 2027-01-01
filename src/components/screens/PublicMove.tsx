"use client";

import { useRef, useState } from "react";
import { useDb } from "../Db";
import { HEAD, PAPER } from "../SignForm";
import { Download, Lock, Message, ShieldCheck } from "../Icons";
import { MovePaper, StopNote } from "../MovePaper";
import { downloadPdf } from "../QuotePaper";
import { Button, Checkbox, ErrorNote, Field, Input, Loading, Notice, useLoad } from "../ui";
import type { LiveQuote, Move, PayTerms } from "@/lib/openQuote";
import { plainError, withRetry } from "@/lib/retry";
import { cardWords, WayPicker } from "./payBits";
import { Decline } from "./publicBits";
import { askPay, Done, Pay, SecureNote, useBack } from "./quotePay";

type Props = { q: LiveQuote; move: Move; token: string; reload: () => void; note: string; setNote: (s: string) => void };

/** The page of a client who already pays the agency somewhere else: one look at what they have, their name, and a payment method. */
export function PublicMove({ q, move, token, reload, note, setNote }: Props) {
  const sb = useDb();
  const [asking, setAsking] = useState(false);
  const signed = q.state === "signed";
  const pdf = (
    <Button variant="ghost" onClick={() => downloadPdf(token)}>
      <Download size={14} /> Download PDF
    </Button>
  );
  const paper = <MovePaper q={q} move={move} signed={signed} />;
  return (
    <main className="flex h-dvh flex-col overflow-y-auto overscroll-contain bg-canvas">
      <div className={`mx-auto w-full ${signed && !q.pay ? "max-w-[680px]" : "max-w-[1040px]"} flex-1 space-y-4 px-3 py-4 sm:px-6 sm:py-10`}>
        {q.mine ? <Notice message="Client view. Confirmation and payment are limited to the client." /> : null}
        {signed && !q.pay ? (
          <>
            <Done q={q}>{pdf}</Done>
            {move.stop === "client" ? <StopNote move={move} agency={q.agency} /> : null}
            {paper}
          </>
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6">
            {paper}
            <div className="space-y-4 lg:sticky lg:top-0">
              {note ? <ErrorNote message={note} /> : null}
              {q.pay ? <Pay q={q} pay={q.pay} token={token} reload={reload} /> : <Confirm q={q} token={token} reload={reload} setNote={setNote} />}
              {signed ? null : (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="plain" disabled={q.mine} onClick={() => setAsking(true)}>
                    <Message size={14} /> Request a change
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      {asking ? <Decline ask noun="request" agency={q.agency} onClose={() => setAsking(false)} send={async (reason) => {
        const { error } = await sb.rpc("quote_decline", { p_token: token, p_version: q.version, p_reason: reason });
        if (error) return plainError(error.message, "Submission failed. Please try again.");
        reload();
        return null;
      }} /> : null}
    </main>
  );
}

/** Their name and how they'll pay, sent together. The card or bank account itself goes in on Stripe's own page. */
function Confirm({ q, token, reload, setNote }: Omit<Props, "note" | "move">) {
  const sb = useDb();
  // The database works out the terms, so the page can't show others.
  const terms = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("pay_preview", { p_token: token, p_picked: [] }));
    if (error) throw new Error(error.message);
    // The agency is changing it: show how it is now.
    if (!data) {
      setNote("These details have changed. Please review them again.");
      reload();
    }
    return { t: data as PayTerms | null };
  }, `move:${token}:${q.version}`);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [way, setWay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const typed = useRef<HTMLInputElement>(null);
  useBack(reload);
  const pay = terms.data?.t;
  const t = pay ? { ...pay, ...(pay.ways.find((w) => w.way === way) ?? pay.ways[0]!) } : null;
  // What's saved already is used again, so nothing is asked for.
  const none = t?.mode === "none";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !t) return;
    if (name.trim().length < 2) {
      typed.current?.focus();
      return setError("Full name required");
    }
    if (!agreed) return setError("Confirmation required");
    setBusy(true);
    setError("");
    setNote("");
    const { error: failed } = await sb.rpc("quote_sign", { p_token: token, p_version: q.version, p_name: name, p_picked: [], p_consent: none ? t.statement : null });
    if (failed) {
      setBusy(false);
      if (/payment terms have changed/.test(failed.message)) terms.reload();
      if (!/has changed|already signed|has expired/.test(failed.message)) return setError(plainError(failed.message, "Submission failed. Please try again."));
      setNote("These details have changed. Please review them again.");
      return reload();
    }
    if (none) return reload();
    const a = await askPay(`/api/pay/${token}`, { statement: t.statement, way: t.way });
    if (a.state === "go" && a.url) return window.location.assign(a.url);
    // They have confirmed. The payment step on its own takes it from here.
    if (a.error) setNote(plainError(a.error, "Payment service unavailable. Please try again."));
    reload();
  }

  return (
    <form onSubmit={submit} className={PAPER}>
      <h2 className={HEAD}>
        <ShieldCheck /> Confirmation
      </h2>
      {terms.error ? <ErrorNote message="Connection problem. Please try again." /> : !t ? <Loading /> : !t.ready ? (
        <p className="text-[14px] wrap-anywhere text-muted">Online payment is currently unavailable. Please contact {q.agency}.</p>
      ) : (
        <>
          <Field label="Full name">
            <Input ref={typed} aria-label="Full name" autoComplete="name" maxLength={200} disabled={q.mine} className="!h-11 text-[16px]" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
          </Field>
          {none && t.card ? <p className="text-[14px] text-muted">Payment method: {cardWords(t.card)}</p> : <WayPicker ways={t.ways} value={t.way} disabled={busy || q.mine} onChange={(w) => { setWay(w); setError(""); }} />}
          <label className="flex cursor-pointer items-start gap-3 text-[14px]">
            <Checkbox className="mt-0.5" label="Confirmation" checked={agreed} disabled={q.mine} onChange={(on) => { setAgreed(on); setError(""); }} />
            <span className="min-w-0 flex-1 text-pretty">{q.agree}</span>
          </label>
          <p className="border-t border-line pt-5 text-[13px] leading-relaxed wrap-anywhere text-muted">{t.statement}</p>
          {error ? <ErrorNote message={error} /> : null}
          <Button type="submit" busy={busy} disabled={q.mine} className="w-full">
            <Lock size={14} /> {none ? "Confirm" : t.kind === "bank" ? "Confirm and add bank account" : "Confirm and add card"}
          </Button>
          <p className="!mt-3 text-center text-[13px] text-muted">Nothing is charged today.</p>
          <div className="!mt-2"><SecureNote /></div>
        </>
      )}
    </form>
  );
}
