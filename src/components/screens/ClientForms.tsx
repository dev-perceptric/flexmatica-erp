"use client";

import { useState } from "react";
import { Calendar, CircleDashed, FormIcon, LinkIcon, Send } from "../Icons";
import { requestLink } from "../forms/bits";
import { requestState, SendForm, type Request } from "../forms/Share";
import { SubmissionSheet } from "../forms/SubmissionSheet";
import type { RecordName } from "../Records";
import { Badge, Button, Empty, IconButton, Td, Th, when, type Tone } from "../ui";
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
  const send = <Button onClick={() => setSending(true)}><Send size={14} /> Send form</Button>;
  return (
    <div>
      {rows.length ? (
        <>
          <div className="mb-3 flex justify-end">{send}</div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left">
              <thead><tr><Th icon={<FormIcon size={13} />}>Form</Th><Th icon={<CircleDashed size={13} />}>Status</Th><Th icon={<Calendar size={13} />}>Date</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={r.token ? "" : "hover:bg-hover"}>
                    <Td>{r.token ? <span className="font-medium wrap-anywhere">{r.name}</span> : <button type="button" className="text-left font-medium wrap-anywhere hover:underline" onClick={() => setOpen(r.id)}>{r.name}</button>}</Td>
                    <Td><Badge tone={r.state.tone}>{r.state.label}</Badge></Td>
                    <Td><span className="whitespace-nowrap tabular-nums">{when(r.at)}</span></Td>
                    <Td>{r.token ? <span className="flex justify-end"><IconButton label="Copy link" align="end" onClick={() => void copyLink(requestLink(r.token!))}><LinkIcon size={14} /></IconButton></span> : null}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : <Empty compact figure="dish" title="No forms yet" action={send} />}
      {sending ? <SendForm client={client} onClose={() => setSending(false)} onSent={reload} /> : null}
      {open ? <SubmissionSheet key={open} id={open} onClose={() => setOpen(null)} onChange={reload} /> : null}
    </div>
  );
}
