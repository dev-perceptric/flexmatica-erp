"use client";

import { useEffect, useRef, useState } from "react";
import { useDb } from "../Db";
import { goToField, HEAD, NOTHING, SignForm, type Signed, type Typing } from "../SignForm";
import { SignSteps, UNPAID } from "../SignSteps";
import { ArrowLeft, ArrowRight, Download, Signature, X } from "../Icons";
import { ContractView } from "../ContractView";
import { SlideStack } from "../ProposalEditor";
import { downloadPdf, QuotePaper } from "../QuotePaper";
import { Button, ErrorNote, Loading, Notice, useAddressTab, useLoad } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { sideOf, type ContractPreview, type LiveQuote, type OpenQuote, type PayTerms } from "@/lib/openQuote";
import { plainError, withRetry } from "@/lib/retry";
import { packOf, pickedBefore, pickWords, roomOf, withPack, totalsOf, PER } from "@/lib/quotes";
import { Closed, Decline, useSeen, Waiting, Withdrawn } from "./publicBits";
import { PublicMove } from "./PublicMove";
import { Done, Pay, SignedBefore, Terms } from "./quotePay";

const MID = "mx-auto max-w-[680px]";
/** Packages stand side by side, so they get more room. */
const WIDE = "mx-auto max-w-[912px]";
const STEPS = ["review", "sign", "pay"] as const;

/** What the client gets from the link: read the quote, add extras, sign it and pay, or decline it. */
export function PublicQuote({ token }: { token: string }) {
  const sb = useDb();
  const open = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("quote_open", { p_token: token }));
    if (error) throw new Error(error.message);
    return { quote: data as OpenQuote | null };
  }, `open:${token}`);
  // Why the page moved on by itself. Kept here because a new version of the quote starts its page afresh.
  const [note, setNote] = useState("");
  const q = open.data?.quote;
  const live = q && (q.state === "open" || q.state === "signed") ? q : null;

  useSeen(q?.state === "open" && q.turn === "first", () => void sb.rpc("quote_seen", { p_token: token }).then(() => {}));
  if (!open.data) return <Waiting error={open.error} reload={open.reload} />;
  if (live?.move) return <PublicMove key={`${live.version}:${live.state}`} q={live} move={live.move} token={token} reload={open.reload} note={note} setNote={setNote} />;
  if (live) return <Live key={`${live.version}:${live.state}:${live.turn}`} q={live} token={token} reload={open.reload} note={note} setNote={setNote} />;
  return <Closed noun={q && "day" in q && q.day ? "move" : "quote"} of={q} />;
}

function Live({ q, token, reload, note, setNote }: { q: LiveQuote; token: string; reload: () => void; note: string; setNote: (s: string) => void }) {
  const sb = useDb();
  const [step, setStep] = useAddressTab(`/q/${token}`, STEPS, "review");
  // What they chose stays in the address, so a reload, a shared link and the PDF all show the same. Only for this version.
  const [before] = useState(() => (q.state === "open" && q.turn === "first" ? pickedBefore(q, new URLSearchParams(window.location.search).get("pick")) : null));
  const [picked, setPicked] = useState(() => new Set(before?.extras ?? q.lines.filter((l) => l.picked && !l.package).map((l) => l.id)));
  const [pack, setPack] = useState(() => before?.pack ?? packOf(q.lines, q.packages)?.id);
  const [declining, setDeclining] = useState(false);
  const [typing, setTyping] = useState<Typing>(NOTHING);
  const top = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const signed = q.state === "signed";
  const second = q.as === "second";
  // Signed by the first person, and still waiting for the second.
  const waits = !signed && !second && q.turn === "second";
  // What signing leads to with the extras they picked. The database works it out, so the page can't show other terms.
  const picks = [...picked, ...(pack ? [pack] : [])].sort();
  const pick = q.state === "open" && q.turn === "first" && (picked.size || pack) ? pickWords(q.version, picks) : "";
  useEffect(() => {
    const at = new URL(window.location.href);
    if ((at.searchParams.get("pick") ?? "") === pick) return;
    if (pick) at.searchParams.set("pick", pick);
    else at.searchParams.delete("pick");
    window.history.replaceState(window.history.state, "", at);
  }, [pick, step]);
  const go = (to: (typeof STEPS)[number]) => {
    setNote("");
    setStep(to);
    top.current?.scrollTo({ top: 0 });
  };
  /** The agency is changing it, or changed it: back to the quote as it is now. */
  const changed = () => {
    go("review");
    setNote("This quote has changed. Please review it again.");
    reload();
    return null;
  };
  const ahead = useLoad(async () => {
    if (signed || step !== "sign") return null;
    const [pay, deal] = await Promise.all([second ? null : withRetry(() => sb.rpc("pay_preview", { p_token: token, p_picked: picks })), withRetry(() => sb.rpc("contract_preview", { p_token: token, p_picked: picks }))]);
    const failed = pay?.error ?? deal.error;
    if (failed && /has changed|has expired/.test(failed.message)) return changed();
    if (failed) throw new Error(failed.message);
    return (second || pay?.data) && deal.data ? { pay: (pay?.data ?? null) as PayTerms | null, deal: deal.data as ContractPreview } : changed();
  }, `${step}:${picks.join()}:${signed}`);
  const lines = withPack(q.lines, pack).map((l) => (l.optional && !l.package ? { ...l, picked: picked.has(l.id) } : l));
  const chosen = packOf(lines, q.packages)?.name;
  const money = (n: number) => formatMoney(n, q.currency);
  const totals = totalsOf(lines, q.tax_bp).map(({ every, total }) => `${every === "month" && roomOf(lines, q.tax_bp) ? "From " : ""}${money(total)} ${PER[every]}${every === "once" && q.plan.length ? ` in ${q.plan.length} payments` : ""}`);

  async function sign(mine: Signed) {
    const none = ahead.data?.pay?.mode === "none" ? ahead.data.pay.statement : null;
    const { error: failed } = await sb.rpc("quote_sign", { p_token: token, p_version: q.version, p_name: mine.name, p_picked: picks, p_consent: none, p_key: ahead.data?.deal.key, p_mark: mine.mark, p_initials: mine.initials, p_fields: mine.fields });
    if (!failed) {
      go(second || q.second ? "review" : "pay");
      reload();
      return null;
    }
    if (/payment terms have changed|contract has changed/.test(failed.message)) {
      ahead.reload();
      return plainError(failed.message);
    }
    // Someone else signed it, or it changed while they were reading: show how it is now.
    if (/has changed|already signed|has expired/.test(failed.message)) {
      go("review");
      setNote(plainError(failed.message));
      reload();
      return null;
    }
    return plainError(failed.message, "Submission failed. Please try again.");
  }

  // From the first signature on, what they picked is what it is.
  const fixed = q.turn !== "first";
  const paper = () => <QuotePaper q={{ ...q, lines }} signed={fixed} onPack={fixed ? undefined : setPack} onPick={fixed ? undefined : (id, on) => setPicked((now) => { const next = new Set(now); if (on) next.add(id); else next.delete(id); return next; })} />;
  const slides = <SlideStack slides={q.proposal} d={{ agency: q.agency, logo: q.logo, client: q.client, title: q.title, date: fmtDay(q.sent_on, { year: true }), lines, packages: q.packages, taxBp: q.tax_bp, currency: q.currency }} />;
  const load = async () => (await withRetry(() => sb.rpc("contract_file", { p_token: token }))).data as string | null;
  const deal = q.contract ? { ...q.contract, values: ahead.data?.deal.values ?? q.contract.values, filled: { ...q.contract.filled, ...typing.filled } } : null;
  const first = { name: q.signed_by ?? "", mark: q.mark, initials: q.initials };
  const contract = deal ? (
    <ContractView
      c={deal}
      terms={ahead.data?.deal.terms ?? q.terms}
      me={fixed ? first : typing.me}
      second={q.second && (second && !signed ? { ...q.second, ...typing.me, on: typing.me.mark ? q.today : null } : q.second)}
      side={fixed ? "second" : "client"}
      signed={signed}
      load={load}
      agency={q.agency}
      logo={q.logo}
      onAsk={signed || q.mine || step !== "sign" ? undefined : (what) => goToField(sheet.current, what, typing.me.name.trim().length > 1)}
    />
  ) : null;
  // Slides and contracts take the room there is; the price stays a readable column.
  const done = signed || waits;
  const wide = done ? Boolean(contract) || q.proposal.length > 0 : step === "sign" ? Boolean(contract) : q.proposal.length > 0 || q.packages.length > 0;
  const width = !wide ? "max-w-[680px]" : step === "sign" && !done ? "max-w-[1180px]" : "max-w-[960px]";
  const pdf = (
    <Button variant="ghost" onClick={() => downloadPdf(token, pick)}>
      <Download size={14} /> Download PDF
    </Button>
  );
  return (
    <main ref={top} className="flex h-dvh flex-col overflow-y-auto overscroll-contain bg-canvas">
      {done && !q.pay ? null : <SignSteps agency={q.agency} logo={q.logo} at={signed ? 2 : step === "sign" ? 1 : 0} steps={second ? UNPAID : undefined} />}
      <div className={`mx-auto w-full ${width} flex-1 space-y-4 px-3 py-4 sm:px-6 sm:py-10`}>
        {q.mine ? <Notice message="Client view. Signature and payment are limited to the client." /> : null}
        {done ? (
          <>
            <div className={MID}>{q.withdrawn ? <Withdrawn agency={q.agency}>{pdf}</Withdrawn> : q.pay ? <Pay q={q} pay={q.pay} token={token} reload={reload} /> : <Done q={q}>{pdf}</Done>}</div>
            {slides}
            <div className={MID}>{paper()}</div>
            {contract}
          </>
        ) : step !== "sign" ? (
          <>
            {note ? <ErrorNote message={note} /> : null}
            {q.changes && !fixed ? <div className={q.packages.length ? WIDE : MID}><Notice message={`Changed since the last version: ${q.changes}`} /></div> : null}
            {slides}
            <div className={q.packages.length ? WIDE : MID}>{paper()}</div>
            <div className="flex flex-wrap justify-center gap-2 py-1">
              {pdf}
              <Button variant="plain" disabled={q.mine} onClick={() => setDeclining(true)}>
                <X size={14} /> Decline
              </Button>
            </div>
          </>
        ) : (
          <>
            <button type="button" onClick={() => go("review")} className="flex min-h-8 items-center gap-1.5 text-muted hover:text-ink">
              <ArrowLeft size={14} /> Back to quote
            </button>
            <div ref={sheet} className={contract ? "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]" : ""}>
              {contract}
              <SignForm
                fields={q.contract?.fields ?? []}
                side={sideOf(q)}
                agree={ahead.data?.pay?.mode === "none" ? `${q.agree} ${ahead.data.pay.statement}` : q.agree}
                label="Sign quote"
                disabled={q.mine}
                ready={Boolean(ahead.data)}
                beside={Boolean(contract)}
                value={typing}
                onChange={setTyping}
                send={sign}
              >
                <div>
                  <h1 className={HEAD}>
                    <Signature /> Signature
                  </h1>
                  <p className="mt-2 text-[14px] wrap-anywhere text-muted">{q.title}</p>
                </div>
                {ahead.error ? <ErrorNote message="Connection problem. Please try again." /> : !ahead.data ? <Loading /> : ahead.data.pay ? <Terms t={ahead.data.pay} q={q} pack={chosen} /> : <SignedBefore by={q.signed_by} on={q.signed_on} pack={chosen} />}
              </SignForm>
            </div>
          </>
        )}
      </div>
      {!done && step !== "sign" ? (
        <div className="sticky bottom-0 border-t border-line bg-panel px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div className={`mx-auto flex flex-wrap ${q.packages.length ? "max-w-[848px]" : "max-w-[632px]"} items-center gap-x-4 gap-y-2`}>
            <p aria-live="polite" className="min-w-0 flex-1 basis-40 leading-snug tabular-nums">
              {chosen ? <span className="block text-[13px] text-muted">{chosen}</span> : null}
              {totals.map((t, i) => (
                <span key={i} className={`block ${i ? "text-muted" : "text-[15px] font-semibold"}`}>
                  {t}
                </span>
              ))}
            </p>
            <Button className="shrink-0" onClick={() => go("sign")}>
              Continue <ArrowRight size={14} />
            </Button>
          </div>
        </div>
      ) : null}
      {declining ? <Decline noun="quote" agency={q.agency} onClose={() => setDeclining(false)} send={async (reason) => {
        const { error } = await sb.rpc("quote_decline", { p_token: token, p_version: q.version, p_reason: reason });
        if (error) return plainError(error.message, "Submission failed. Please try again.");
        reload();
        return null;
      }} /> : null}
    </main>
  );
}
