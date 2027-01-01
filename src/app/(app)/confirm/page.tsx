"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Card } from "@/components/Card";
import { useDb } from "@/components/Db";
import { LinkExpired } from "@/components/LinkExpired";
import { Button, ErrorNote } from "@/components/ui";
import { nextPage } from "@/lib/nextPage";
import { plainError } from "@/lib/plainError";

/** Where the link in a confirmation email leads. The button uses the link up, not opening it: mail programs open links to check them. */
export default function Confirm() {
  const db = useDb();
  const router = useRouter();
  const q = useSearchParams();
  const token = q.get("token") ?? "";
  /** One of the two links for a new address. */
  const change = q.has("change");
  const [half, setHalf] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(!token);

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const { data, error: e } = await db.auth.verifyOtp({ token_hash: token, type: change ? "email_change" : "email" });
      // The first of two links says nothing else: the other address still has to agree.
      if (!e && change && !data.session) return setHalf(true);
      if (!e) return router.replace(nextPage());
      if (e.code === "otp_expired" || e.status === 403) setExpired(true);
      else setError(plainError(e.message, "Couldn't confirm the email"));
    } catch {
      setError("Couldn't reach the server");
    }
    setBusy(false);
  }

  // Signing in sends a new link by itself while the address isn't confirmed.
  if (half) return <Card title="One more link"><p className="text-muted">Thank you. We also sent a link to the other address. Once that one is used too, your account has its new address.</p></Card>;
  if (expired) return change ? <LinkExpired title="New email address" href="/settings/account" label="Open your account" /> : <LinkExpired title="Email confirmation" href="/login" label="Sign in" />;
  return (
    <Card title={change ? "New email address" : "Email confirmation"}>
      {error ? <ErrorNote message={error} /> : null}
      <Button busy={busy} onClick={() => void confirm()} className="w-full">{change ? "Agree to the change" : "Confirm email"}</Button>
    </Card>
  );
}
