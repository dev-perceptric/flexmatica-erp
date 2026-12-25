"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card } from "@/components/Card";
import { Lock, Mail } from "@/components/Icons";
import { useDb, useSession } from "@/components/Db";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { plainError } from "@/lib/plainError";

/** The page to open after signing in: only ever one of our own, whatever the link says. */
function nextPage() {
  const next = new URL(new URLSearchParams(window.location.search).get("next") ?? "/", window.location.origin);
  return next.origin === window.location.origin ? next.pathname + next.search : "/";
}

export default function Login() {
  const db = useDb();
  const router = useRouter();
  const session = useSession();
  const [mode, setMode] = useState<"in" | "up">(() => (new URLSearchParams(window.location.search).has("new") ? "up" : "in"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (session) router.replace(nextPage());
  }, [session, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const res = mode === "in" ? await db.auth.signInWithPassword({ email, password }) : await db.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + nextPage() } });
    setBusy(false);
    if (res.error) return setError(res.error.code === "invalid_credentials" ? "Incorrect email or password" : plainError(res.error.message, "Couldn't sign in"));
    // A new account that must confirm its email first has no session yet.
    if (!res.data.session) setSent(true);
  }

  if (sent) return <Card title="Email confirmation"><p className="text-muted">Please open the link sent to <span className="wrap-anywhere text-ink">{email}</span>.</p></Card>;
  return (
    <Card title={mode === "in" ? "Sign in" : "New account"}>
      <form onSubmit={submit} className="space-y-4">
        <Field icon={<Mail />} label="Email">
          <Input type="email" autoComplete="email" aria-label="Email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field icon={<Lock />} label="Password" aside={mode === "up" ? <span className="text-[12px] text-faint">Minimum 10 characters</span> : null}>
          <Input type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} aria-label="Password" required minLength={mode === "up" ? 10 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error ? <ErrorNote message={error} /> : null}
        <Button type="submit" busy={busy} className="w-full">
          {mode === "in" ? "Sign in" : "Create account"}
        </Button>
      </form>
      <button type="button" className="text-[13px] text-muted hover:text-ink" onClick={() => { setMode(mode === "in" ? "up" : "in"); setError(""); }}>
        {mode === "in" ? "Create an account" : "Sign in instead"}
      </button>
    </Card>
  );
}
