"use client";

import { useRef, useState } from "react";
import { ContractView } from "../ContractView";
import { useDb } from "../Db";
import { ArrowRight, Download, ScrollText, Signature, X } from "../Icons";
import { saveFile } from "../QuotePaper";
import { goToField, HEAD, NOTHING, SignForm, type Signed, type Typing } from "../SignForm";
import { SignSteps, UNPAID } from "../SignSteps";
import { Button, ErrorNote, Notice, useAddressTab, useLoad } from "../ui";
import { fmtDay } from "@/lib/format";
import type { LiveAgreement, OpenAgreement } from "@/lib/openAgreement";
import { sideOf } from "@/lib/openQuote";
import { plainError, withRetry } from "@/lib/retry";
import { Closed, Decline, useSeen, Waiting } from "./publicBits";
import { Signatures, SignedBefore } from "./PublicQuote";

/** What the client gets from a contract's link: read it, then sign or decline it. */
export function PublicAgreement({ token }: { token: string }) {
  const sb = useDb();
  const open = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("agreement_open", { p_token: token }));
    if (error) throw new Error(error.message);
    return { a: data as OpenAgreement | null };
  }, `agreement:${token}`);
  // Kept here because a new version starts its page afresh.
  const [note, setNote] = useState("");
  const a = open.data?.a;
  useSeen(a?.state === "open" && a.turn === "first", () => void sb.rpc("agreement_seen", { p_token: token }).then(() => {}));
  if (!open.data) return <Waiting error={open.error} reload={open.reload} />;
  if (a && (a.state === "open" || a.state === "signed")) return <Live key={`${a.version}:${a.state}:${a.turn}`} a={a} token={token} reload={open.reload} note={note} setNote={setNote} />;
  return <Closed noun="contract" of={a} />;
}

function Live({ a, token, reload, note, setNote }: { a: LiveAgreement; token: string; reload: () => void; note: string; setNote: (s: string) => void }) {
  const sb = useDb();
  const [step, setStep] = useAddressTab(`/s/${token}`, ["review", "sign"] as const, "review");
  const [typing, setTyping] = useState<Typing>(NOTHING);
  const [declining, setDeclining] = useState(false);
  const top = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const signed = a.state === "signed";
  const second = a.as === "second";
  // Theirs is in, whether or not the other one's is.
  const done = signed || (!second && a.turn === "second");
  const signing = step === "sign" && !done;
  const go = (to: "review" | "sign") => {
    setNote("");
    setStep(to);
    top.current?.scrollTo({ top: 0 });
  };
  async function sign(mine: Signed) {
    const { error } = await sb.rpc("agreement_sign", { p_token: token, p_version: a.version, p_name: mine.name, p_key: a.key, p_mark: mine.mark, p_initials: mine.initials, p_fields: mine.fields });
    if (error && !/has changed|already signed|has expired/.test(error.message)) return plainError(error.message, "Submission failed. Please try again.");
    go("review");
    // Someone else signed it, or it changed while they were reading: show how it is now.
    if (error) setNote(plainError(error.message));
    reload();
    return null;
  }
  const load = async () => (await withRetry(() => sb.rpc("agreement_file", { p_token: token }))).data as string | null;
  const first = { name: a.signed_by ?? "", mark: a.mark, initials: a.initials };
  const fixed = a.turn !== "first";
  const contract = (
    <ContractView
      c={{ ...a.contract, filled: { ...a.contract.filled, ...typing.filled } }}
      terms={a.terms}
      me={fixed ? first : typing.me}
      second={a.second && (second && !signed ? { ...a.second, ...typing.me, on: null } : a.second)}
      side={fixed ? "second" : "client"}
      signed={signed}
      load={load}
      agency={a.agency}
      logo={a.logo}
      onAsk={!signing || a.mine ? undefined : (what) => goToField(sheet.current, what, typing.me.name.trim().length > 1)}
    />
  );
  const pdf = (
    <Button variant="ghost" onClick={() => saveFile(`/s/${token}/pdf`)}>
      <Download size={14} /> Download PDF
    </Button>
  );
  return (
    <main ref={top} className="flex h-dvh flex-col overflow-y-auto overscroll-contain bg-canvas">
      {done ? null : <SignSteps agency={a.agency} logo={a.logo} at={signing ? 1 : 0} steps={UNPAID} />}
      <div className={`mx-auto w-full ${signing ? "max-w-[1180px]" : "max-w-[960px]"} flex-1 space-y-4 px-3 py-4 sm:px-6 sm:py-10`}>
        {a.mine ? <Notice message="Client view. Signature is limited to the client." /> : null}
        {note ? <ErrorNote message={note} /> : null}
        {done ? (
          <section className="mx-auto flex max-w-[680px] flex-col items-center px-5 pt-4 pb-6 text-center sm:px-8">
            <span className="rise flex size-12 items-center justify-center rounded-full bg-success-soft text-success">
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="draw-check size-6">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </span>
            <h1 className="rise mt-4 text-[24px] font-semibold [--d:60ms]">Signature complete</h1>
            <dl className="rise mt-5 w-full max-w-sm space-y-2 text-[14px] [--d:110ms]">
              <Signatures q={a} />
            </dl>
            <div className="rise mt-6 [--d:170ms]">{pdf}</div>
          </section>
        ) : null}
        {signing ? (
          <div ref={sheet} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            {contract}
            <SignForm fields={a.contract.fields ?? []} side={sideOf(a)} agree={a.agree} label="Sign contract" disabled={a.mine} ready beside value={typing} onChange={setTyping} send={sign}>
              <div>
                <h1 className={HEAD}>
                  <Signature /> Signature
                </h1>
                <p className="mt-2 text-[14px] wrap-anywhere text-muted">{a.name}</p>
              </div>
              {second ? <SignedBefore by={a.signed_by} on={a.signed_on} /> : null}
            </SignForm>
          </div>
        ) : (
          contract
        )}
        {done || signing ? null : (
          <div className="flex flex-wrap justify-center gap-2 py-1">
            {pdf}
            <Button variant="plain" disabled={a.mine} onClick={() => setDeclining(true)}>
              <X size={14} /> Decline
            </Button>
          </div>
        )}
      </div>
      {done || signing ? null : (
        <div className="sticky bottom-0 border-t border-line bg-panel px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-[912px] flex-wrap items-center gap-x-4 gap-y-2">
            <p className="flex min-w-0 flex-1 basis-40 items-start gap-2 leading-snug">
              <ScrollText size={16} className="mt-0.5 shrink-0 text-muted" />
              <span className="min-w-0 wrap-anywhere">
                <span className="block text-[15px] font-semibold">{a.name}</span>
                <span className="block text-muted">Open until {fmtDay(a.expires_on, { year: true })}</span>
              </span>
            </p>
            <Button className="shrink-0" onClick={() => go("sign")}>
              Continue <ArrowRight size={14} />
            </Button>
          </div>
        </div>
      )}
      {declining ? (
        <Decline
          noun="contract"
          agency={a.agency}
          onClose={() => setDeclining(false)}
          send={async (reason) => {
            const { error } = await sb.rpc("agreement_decline", { p_token: token, p_version: a.version, p_reason: reason });
            if (error) return plainError(error.message, "Submission failed. Please try again.");
            reload();
            return null;
          }}
        />
      ) : null}
    </main>
  );
}
