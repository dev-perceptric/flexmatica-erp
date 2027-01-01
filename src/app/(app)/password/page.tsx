"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { Card } from "@/components/Card";
import { useDb } from "@/components/Db";
import { Lock } from "@/components/Icons";
import { LinkExpired } from "@/components/LinkExpired";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { nextPage } from "@/lib/nextPage";
import { plainError } from "@/lib/plainError";

/** Where the link in a password email leads. The link is used up by the button, not by opening it: mail programs open links to check them. */
export default function NewPassword() {
  const db = useDb();
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const opened = useRef(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(!token);

  async function save() {
    if (!opened.current) {
      const { error: e } = await db.auth.verifyOtp({ token_hash: token, type: "recovery" });
      if (e?.code === "otp_expired" || e?.status === 403) return setExpired(true);
      if (e) return setError(plainError(e.message, "Couldn't save the password"));
      // From here the person is signed in, so a password that isn't accepted can be typed again.
      opened.current = true;
    }
    const { error: e } = await db.auth.updateUser({ password });
    // The password they already have works just as well.
    if (e && e.code !== "same_password") return setError(plainError(e.message, "Couldn't save the password"));
    router.replace(nextPage());
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    await save().catch(() => setError("Couldn't reach the server"));
    setBusy(false);
  }

  if (expired) return <LinkExpired title="New password" href="/login?reset" label="Request a new link" />;
  return (
    <Card title="New password">
      <form onSubmit={submit} className="space-y-4">
        <Field icon={<Lock />} label="Password" aside={<span className="text-[12px] text-faint">Minimum 10 characters</span>}>
          <Input type="password" autoComplete="new-password" aria-label="Password" required minLength={10} autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error ? <ErrorNote message={error} /> : null}
        <Button type="submit" busy={busy} className="w-full">Save password</Button>
      </form>
    </Card>
  );
}
