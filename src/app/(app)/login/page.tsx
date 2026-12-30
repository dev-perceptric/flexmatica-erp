"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Card } from "@/components/Card";
import { Lock, Mail } from "@/components/Icons";
import { useDb, useMail, useSession } from "@/components/Db";
import { Button, Checkbox, ErrorNote, Field, Input } from "@/components/ui";
import { nextPage } from "@/lib/nextPage";
import { plainError } from "@/lib/plainError";

type Mode = "in" | "up" | "reset";
const TITLE = { in: "Sign in", up: "New account", reset: "Password reset" };
const PRESS = { in: "Sign in", up: "Create account", reset: "Send link" };
const quiet = "text-[13px] text-muted hover:text-ink";

export default function Login() {
  const db = useDb();
  const emails = useMail();
  const router = useRouter();
  const session = useSession();
  // Not window.location: coming from another page of the app, that still holds the old address here.
  const q = useSearchParams();
  const [mode, setMode] = useState<Mode>(q.has("new") ? "up" : q.has("reset") ? "reset" : "in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tips, setTips] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  // An address can only be confirmed by email. Without emails nobody can make an account by themselves, unless this
  // server takes addresses as they are.
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (mode !== "up" || emails) return;
    fetch("/auth/v1/settings").then((r) => r.json()).then((s) => setClosed(s.mailer_autoconfirm === false), () => {});
  }, [mode, emails]);
  useEffect(() => {
    if (session) router.replace(nextPage());
  }, [session, router]);

  function go(to: Mode) {
    setMode(to);
    setError("");
    setSent("");
  }

  /** Does what the button says. Answers what went wrong, or nothing. */
  async function send(): Promise<string> {
    const emailRedirectTo = window.location.origin + nextPage();
    if (mode === "reset") {
      const { error: e } = await db.auth.resetPasswordForEmail(email);
      // Asked twice within a minute: the first email is on its way.
      if (e && e.code !== "over_email_send_rate_limit") return plainError(e.message, "Couldn't send the link");
      setSent("Password reset");
      return "";
    }
    if (mode === "up") {
      const { data, error: e } = await db.auth.signUp({ email, password, options: { emailRedirectTo, data: { tips: tips ? "yes" : "no" } } });
      if (e && e.code !== "over_email_send_rate_limit") return plainError(e.message, "Couldn't create the account");
      // A new account that must confirm its email first has no session yet.
      if (!data.session) setSent("Email confirmation");
      return "";
    }
    const { error: e } = await db.auth.signInWithPassword({ email, password });
    if (!e) return "";
    if (e.code === "invalid_credentials") return "Incorrect email or password";
    if (e.code !== "email_not_confirmed") return plainError(e.message, "Couldn't sign in");
    // The right password for an account that never opened its link: send a new one.
    const again = await db.auth.resend({ type: "signup", email, options: { emailRedirectTo } });
    if (again.error && again.error.code !== "over_email_send_rate_limit") return plainError(again.error.message, "Couldn't send the link");
    setSent("Email confirmation");
    return "";
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setError(await send().catch(() => "Couldn't reach the server"));
    setBusy(false);
  }

  if (sent)
    return (
      <Card title={sent}>
        <p className="text-muted">
          {mode === "reset" ? "If the address has an account, a link is on its way to " : "Please open the link sent to "}
          <span className="wrap-anywhere text-ink">{email}</span>. It expires in one hour.
        </p>
        <button type="button" className={quiet} onClick={() => go("in")}>Sign in instead</button>
      </Card>
    );
  if (mode === "up" && closed)
    return (
      <Card title="New accounts">
        <p className="text-muted">Sign-up is not open yet.</p>
        <button type="button" className={quiet} onClick={() => go("in")}>Sign in instead</button>
      </Card>
    );
  return (
    <Card title={TITLE[mode]}>
      <form onSubmit={submit} className="space-y-4">
        <Field icon={<Mail />} label="Email">
          <Input type="email" autoComplete="email" aria-label="Email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {mode === "reset" ? null : (
          <Field icon={<Lock />} label="Password" aside={mode === "up" ? <span className="text-[12px] text-faint">Minimum 10 characters</span> : null}>
            <Input type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} aria-label="Password" required minLength={mode === "up" ? 10 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        )}
        {mode === "up" && emails ? (
          <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-muted">
            <Checkbox checked={tips} onChange={setTips} />
            Setup tips by email
          </label>
        ) : null}
        {mode === "up" ? (
          <p className="text-[13px] text-muted">
            By creating an account, you agree to the <a className="underline hover:text-ink" href="https://flexmatica.com/terms" target="_blank">Terms of Service</a> and acknowledge the <a className="underline hover:text-ink" href="https://flexmatica.com/privacy" target="_blank">Privacy Policy</a>.
          </p>
        ) : null}
        {error ? <ErrorNote message={error} /> : null}
        <Button type="submit" busy={busy} className="w-full">{PRESS[mode]}</Button>
      </form>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-2">
        <button type="button" className={quiet} onClick={() => go(mode === "in" ? "up" : "in")}>
          {mode === "in" ? "Create an account" : "Sign in instead"}
        </button>
        {mode === "in" && emails ? <button type="button" className={quiet} onClick={() => go("reset")}>Reset password</button> : null}
      </div>
    </Card>
  );
}
