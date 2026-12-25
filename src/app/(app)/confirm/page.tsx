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
  const token = useSearchParams().get("token") ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(!token);

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const { error: e } = await db.auth.verifyOtp({ token_hash: token, type: "email" });
      if (!e) return router.replace(nextPage());
      if (e.code === "otp_expired" || e.status === 403) setExpired(true);
      else setError(plainError(e.message, "Couldn't confirm the email"));
    } catch {
      setError("Couldn't reach the server");
    }
    setBusy(false);
  }

  // Signing in sends a new link by itself while the address isn't confirmed.
  if (expired) return <LinkExpired title="Email confirmation" href="/login" label="Sign in" />;
  return (
    <Card title="Email confirmation">
      {error ? <ErrorNote message={error} /> : null}
      <Button busy={busy} onClick={() => void confirm()} className="w-full">Confirm email</Button>
    </Card>
  );
}
