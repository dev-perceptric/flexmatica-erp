"use client";

import { useState } from "react";
import { AlignLeft, Dollar, LinkIcon, Repeat, Send, Tag } from "../Icons";
import { useMail } from "../Db";
import { notify } from "../Undo";
import { Modal } from "../Overlay";
import { Button, ErrorNote, Field, Input, Segmented, TextArea, useApp } from "../ui";
import { type Every, EVERY_LABEL } from "@/lib/quotes";
import { plainError } from "@/lib/retry";
import { copyLink, quoteLink } from "./quoteBits";
import { MoneyInput } from "./QuoteLines";

/** Extra work for a client who already pays: a small quote, sent at once. It goes by email, or its link is copied, ready for the client. */
export function ExtraWork({ client, request, onClose, onSent }: { client: string; /** What the client asked for, when this is the answer to it. */ request?: { id: string; title: string; body: string }; onClose: () => void; onSent: () => void }) {
  const { sb, ws } = useApp();
  const emailed = useMail();
  const [title, setTitle] = useState(request?.title.slice(0, 200) ?? "");
  const [description, setDescription] = useState(request?.body.slice(0, 4000) ?? "");
  const [every, setEvery] = useState<Every>("once");
  const [price, setPrice] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  async function send() {
    if (busy) return;
    if (!title.trim()) return setError("Title required");
    if (price < 1) return setError("Price required");
    setBusy(true);
    setError("");
    // Not tried again by itself: an answer lost on the way could mean it was already sent.
    const { data, error: failed } = await sb.rpc(request ? "request_quote" : "quote_extra", { ...(request ? { p_id: request.id } : { p_company: client }), p_title: title, p_description: description, p_price: price, p_every: every });
    setBusy(false);
    if (failed) return setError(plainError(failed.message, "Couldn't send it"));
    const made = (data as { token: string }).token;
    onSent();
    if (emailed) {
      notify("Quote sent by email", { label: "Copy link", run: () => void copyLink(quoteLink(made)) });
      return onClose();
    }
    setToken(made);
    void copyLink(quoteLink(made), "Sent. Link copied");
  }
  if (token)
    return (
      <Modal title="Link for the client" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Done</Button><Button onClick={() => void copyLink(quoteLink(token))}><LinkIcon size={14} /> Copy link</Button></>}>
        <p className="text-[12px] wrap-anywhere text-muted select-all">{quoteLink(token)}</p>
      </Modal>
    );
  return (
    <Modal title="Extra work" onClose={onClose} submit locked={busy} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void send()}><Send size={14} /> Send</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Title">
          <Input aria-label="Title" autoFocus maxLength={200} placeholder="Landing page" value={title} onChange={(e) => { setTitle(e.target.value); setError(""); }} />
        </Field>
        <Field icon={<Repeat />} label="Billing">
          <Segmented<Every> value={every} onChange={setEvery} options={(["once", "month", "quarter", "year"] as const).map((value) => ({ value, label: EVERY_LABEL[value] }))} />
        </Field>
        <Field icon={<Dollar />} label="Price">
          <MoneyInput label="Price" currency={ws.currency} value={price} strict onChange={(n) => { setPrice(n); setError(""); }} />
        </Field>
        <Field icon={<AlignLeft />} label="Description">
          <TextArea aria-label="Description" rows={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
