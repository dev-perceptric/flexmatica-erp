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

/** A link with nothing to do on it right now. `noun` is "quote" or "contract". */
export function Closed({ noun, of }: { noun: "quote" | "contract"; of: { state: string; agency: string; logo: string | null } | null | undefined }) {
  const Noun = noun === "quote" ? "Quote" : "Contract";
  const ask = of ? `Please contact ${of.agency} for a new link.` : "Please check the address.";
  const [title, text, figure] = ({
    updating: [`${Noun} revision in progress`, "The new version will be available at this link.", "format"],
    waiting: ["First signature pending", `The ${noun} is available at this link after the first signature.`, "format"],
    declined: [`${Noun} declined`, `For any changes, please contact ${of?.agency}.`, "query"],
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

/** `send` gives back what went wrong, or nothing. */
export function Decline({ noun, agency, send, onClose }: { noun: string; agency: string; send: (reason: string) => Promise<string | null>; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go() {
    if (busy) return;
    setBusy(true);
    const failed = await send(reason);
    if (!failed) return;
    setBusy(false);
    setError(failed);
  }
  return (
    <Modal
      title="Decline reason"
      onClose={onClose}
      submit
      locked={busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" busy={busy} onClick={() => void go()}>
            Decline {noun}
          </Button>
        </>
      }
    >
      <Field label={`Message to ${agency} (optional)`}>
        <TextArea aria-label="Reason" autoFocus rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}
