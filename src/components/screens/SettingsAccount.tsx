"use client";

import { useState } from "react";
import { useMail } from "../Db";
import { Mail, User } from "../Icons";
import { Button, ErrorNote, Field, Input, Property, Section, useApp } from "../ui";
import { plainError } from "@/lib/plainError";

/** The person's own account, the same in every agency they're in. A new address needs a yes from the old one and the new one. */
export function AccountSection() {
  const { sb, session } = useApp();
  const emails = useMail();
  const now = session.user.email ?? "";
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    if (busy) return;
    if (to === now.toLowerCase()) return setError("This is your address already");
    setBusy(true);
    setError("");
    const { data, error: e_ } = await sb.auth.updateUser({ email: to }, { emailRedirectTo: `${window.location.origin}/settings/account` }).catch(() => ({ data: { user: null }, error: { code: "", message: "Couldn't reach the server" } }));
    setBusy(false);
    if (e_) return setError(e_.code === "email_exists" ? "This address can't be used" : e_.code === "over_email_send_rate_limit" ? "Please wait a minute before you ask again" : plainError(e_.message, "Couldn't change the address"));
    // A server that takes addresses as they are has changed it already, and every screen shows it.
    if (data.user?.email === to) return window.location.reload();
    setSent(to);
    setOpen(false);
  }
  return (
    <Section icon={<User />} label="Your account">
      <div className="mt-1 space-y-0.5">
        <Property icon={<Mail />} label="Email">
          <span className="flex flex-wrap items-center gap-2 px-2">
            <span className="min-w-0 flex-1 wrap-anywhere">{now}</span>
            {open || !emails ? null : <Button variant="ghost" onClick={() => { setEmail(""); setError(""); setOpen(true); }}>Change</Button>}
          </span>
        </Property>
      </div>
      {sent && !open ? <p role="status" className="pt-3 text-[13px] text-muted wrap-anywhere">We sent a link to {now} and one to {sent}. Please open both within an hour. Until then you sign in as before.</p> : null}
      {open ? (
        <form onSubmit={save} className="space-y-3 pt-3">
          <Field icon={<Mail />} label="New email address"><Input type="email" autoComplete="email" aria-label="New email address" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <p className="text-[12px] text-muted">We send a link to both addresses, and both have to be opened. Your work, your agencies and open invitations move along.</p>
          {error ? <ErrorNote message={error} /> : null}
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" busy={busy}>Send links</Button></div>
        </form>
      ) : null}
    </Section>
  );
}
