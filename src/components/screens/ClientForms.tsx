"use client";

import { useState } from "react";
import { Calendar, CircleDashed, FormIcon, LinkIcon, Send } from "../Icons";
import { requestLink } from "../forms/bits";
import { requestState, SendForm, type Request } from "../forms/Share";
import { SubmissionSheet } from "../forms/SubmissionSheet";
import type { RecordName } from "../Records";
import { Sheet } from "../Sheet";
import { Badge, Button, HeaderAction, IconButton, type Tone, when } from "../ui";
import { copyLink } from "./quoteBits";

export type ClientRequest = Request & { forms: { name: string } | null };
export type ClientSubmission = { id: string; form_name: string; created_at: string; spam: string | null };

/** What this client was asked and what they answered, newest first. */
export function ClientForms({ client, requests, submissions, reload }: { client: RecordName; requests: ClientRequest[]; submissions: ClientSubmission[]; reload: () => void }) {
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const rows: { id: string; name: string; at: string; state: { label: string; tone: Tone }; token?: string }[] = [
    ...submissions.map((s) => ({ id: s.id, name: s.form_name, at: s.created_at, state: { label: "Submitted", tone: "green" as Tone } })),
    ...requests.filter((r) => !r.answered_at).map((r) => ({ id: r.id, name: r.forms?.name ?? "Form", at: r.sent_at, state: requestState(r), token: r.token })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return (
    <div>
      <HeaderAction><Button onClick={() => setSending(true)}><Send size={14} /> Send form</Button></HeaderAction>
      <Sheet
        label="Forms"
        cols={[{ label: "Form", icon: <FormIcon /> }, { label: "Status", icon: <CircleDashed /> }, { label: "Date", icon: <Calendar /> }, { label: "Actions", hideLabel: true, width: 48 }]}
        rows={rows.map((r) => ({
          key: r.id,
          open: r.token ? undefined : () => setOpen(r.id),
          cells: [
            <span key="n" className="font-medium wrap-anywhere">{r.name}</span>,
            <Badge key="s" tone={r.state.tone}>{r.state.label}</Badge>,
            <span key="d" className="whitespace-nowrap tabular-nums">{when(r.at)}</span>,
            r.token ? <IconButton key="l" label="Copy link" align="end" className="size-6" onClick={() => void copyLink(requestLink(r.token!))}><LinkIcon size={14} /></IconButton> : null,
          ],
        }))}
      />
      {sending ? <SendForm client={client} onClose={() => setSending(false)} onSent={reload} /> : null}
      {open ? <SubmissionSheet key={open} id={open} onClose={() => setOpen(null)} onChange={reload} /> : null}
    </div>
  );
}
