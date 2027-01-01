"use client";

import { useEffect, useRef, useState } from "react";
import { Refresh } from "../Icons";
import { Modal } from "../Overlay";
import { AgencyMark } from "../QuotePaper";
import { Button, Empty, ErrorNote, Field, Loading, TextArea } from "../ui";

// What the client's pages for a quote, an invoice and a contract share.

/** Email scanners open links too, so a page counts as opened only once it has been on a real screen for a moment. */
export function useSeen(on: boolean, tell: () => void) {
  const latest = useRef(tell);
  useEffect(() => {
    latest.current = tell;
  });
  useEffect(() => {
    if (!on) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(t);
      if (document.visibilityState === "visible") t = setTimeout(() => latest.current(), 1000);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", look);
    };
  }, [on]);
}

/** Before there's an answer: loading, or a way to try again. */
export const Waiting = ({ error, reload }: { error: unknown; reload: () => void }) => (
  <main className="min-h-dvh bg-canvas p-6">
    {error ? <Empty title="Connection problem" action={<Button onClick={reload}><Refresh size={14} /> Try again</Button>} /> : <div className="mx-auto max-w-[680px]"><Loading /></div>}
  </main>
);

/** A link with nothing to do on it right now. A "move" is the page of a client who already pays the agency somewhere else. */
export function Closed({ noun: of_, of }: { noun: "quote" | "contract" | "move"; of: { state: string; agency: string; logo: string | null } | null | undefined }) {
  const noun = of_ === "move" ? "request" : of_;
  const Noun = { quote: "Quote", contract: "Contract", move: "Request" }[of_];
  const ask = of ? `Please contact ${of.agency} for a new link.` : "Please check the address.";
  const [title, text, figure] = ({
    updating: [`${Noun} revision in progress`, "The new version will be available at this link.", "format"],
    waiting: ["First signature pending", `The ${noun} is available at this link after the first signature.`, "format"],
    declined: of_ === "move" ? ["Change requested", `${of?.agency} will send the new version to you.`, "format"] : [`${Noun} declined`, `For any changes, please contact ${of?.agency}.`, "query"],
    expired: [`Expired ${noun}`, ask, "padlock"],
  } as const)[(of?.state ?? "") as "updating"] ?? ["Invalid link", ask, "padlock"];
  return (
    <main className="min-h-dvh bg-panel">
      {of ? (
        <div className="px-5 pt-6 sm:px-8">
          <AgencyMark name={of.agency} logo={of.logo} />
        </div>
      ) : null}
      <Empty figure={figure} title={title}>
        {text}
      </Empty>
    </main>
  );
}

/** `send` gives back what went wrong, or nothing. With `ask` it asks for something else instead of saying no, so the message is required. */
export function Decline({ noun, agency, ask = false, send, onClose }: { noun: string; agency: string; ask?: boolean; send: (reason: string) => Promise<string | null>; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go() {
    if (busy) return;
    if (ask && !reason.trim()) return setError("Message required");
    setBusy(true);
    const failed = await send(reason);
    if (!failed) return;
    setBusy(false);
    setError(failed);
  }
  return (
    <Modal
      title={ask ? "Requested change" : "Decline reason"}
      onClose={onClose}
      submit
      locked={busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={ask ? "primary" : "danger"} busy={busy} onClick={() => void go()}>
            {ask ? "Send request" : `Decline ${noun}`}
          </Button>
        </>
      }
    >
      <Field label={`Message to ${agency}${ask ? "" : " (optional)"}`}>
        <TextArea aria-label={ask ? "Message" : "Reason"} autoFocus rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}

/** Signed, never paid, and taken back by the agency. What was signed stays theirs to keep. */
export const Withdrawn = ({ agency, children }: { agency: string; children: React.ReactNode }) => (
  <section className="flex flex-col items-center gap-3 px-5 py-4 text-center sm:px-8">
    <h1 className="text-[24px] font-semibold">Quote withdrawn</h1>
    <p className="max-w-sm text-[14px] wrap-anywhere text-muted">{agency} withdrew this quote after it was signed. No payment is due.</p>
    {children}
  </section>
);
