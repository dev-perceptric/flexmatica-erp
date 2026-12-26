import { useEffect, useState } from "react";
import { plainError } from "@/lib/retry";
import { ASK_EVERY, askPay, useBack } from "./PublicQuote";

/** Paying on a client's page: the card or bank account goes in on Stripe's own page, and only Stripe's word makes it paid.
 *  `started`: back from there, or a payment page is still open somewhere, so ask before offering to pay. */
export function usePay(path: string, started: boolean, terms: { way: string; statement: string; /** An invoice's whole plan at once. */ early?: boolean }, reload: () => void) {
  const [phase, setPhase] = useState<"asking" | "pending" | "rest">(started ? "asking" : "rest");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (phase === "rest") return;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const look = async () => {
      const a = await askPay(path, { check: true });
      if (!live) return;
      if (a.state === "paid" || a.state === "processing") {
        setPhase("rest");
        return reload();
      }
      if (a.state === "open") return setPhase("rest");
      setPhase("pending");
      timer = setTimeout(() => void look(), ASK_EVERY);
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [phase, path, reload]);
  useBack(() => {
    setBusy(false);
    setPhase("asking");
  });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const a = await askPay(path, { statement: terms.statement, way: terms.way, early: terms.early });
    if (a.state === "go" && a.url) return window.location.assign(a.url);
    setBusy(false);
    if (a.state === "paid" || a.state === "processing") return reload();
    if (a.state === "pending") return setPhase("pending");
    setError(plainError(a.error, "Payment service unavailable. Please try again."));
    if (/terms have changed/.test(a.error ?? "")) reload();
  }
  return { phase, busy, error, setError, submit };
}
