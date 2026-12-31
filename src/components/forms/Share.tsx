"use client";

import Link from "next/link";
import { create } from "qrcode";
import { useMemo, useState } from "react";
import { useMail } from "../Db";
import { askConfirm, askText } from "../Dialogs";
import { Building, CircleDashed, Code, CreditCard, Download, ExternalLink, Globe, LinkIcon, Pencil, Plus, QrIcon, Send, Trash, UserIcon } from "../Icons";
import { Modal } from "../Overlay";
import { RecordPicker, type RecordName } from "../Records";
import { Badge, Button, Empty, ErrorNote, Field, IconButton, Loading, must, Section, Switch, Td, Th, useApp, useLoad, when, type Tone } from "../ui";
import { notify } from "../Undo";
import { slugOf } from "@/lib/forms/schema";
import { plainError } from "@/lib/retry";
import { attempt, copyLink } from "../screens/quoteBits";
import { blank } from "../screens/shared";
import { formLink, requestLink } from "./bits";

const LINE = "flex min-h-9 flex-1 items-center rounded-md bg-hover px-3 py-1.5 font-mono text-[12px] whitespace-pre-wrap wrap-anywhere select-all";

/** Every way a lead form reaches people: its link, a website, a button that opens it, and a code to scan. */
export function ShareLead({ form, onKey }: { form: { id: string; key: string; name: string }; onKey: (key: string) => void }) {
  const { sb } = useApp();
  const link = formLink(form.key);
  const script = `<script src="${window.location.origin}/forms.js" async></script>`;
  async function rename() {
    const typed = await askText("Link address", { initial: form.key, ok: "Save" });
    const key = typed && slugOf(typed);
    if (!key || key === form.key) return;
    if (key.length < 3) return notify("Address of at least 3 characters required");
    if (!(await askConfirm("Change the link address?", { body: "The current link, website embeds and QR codes will stop working.", ok: "Change address" }))) return;
    const { error } = await sb.from("forms").update({ key }).eq("id", form.id).select("id").single();
    if (error) return notify(error.code === "23505" ? "This address is already in use" : plainError(error.message, "Couldn't change the address"));
    onKey(key);
    notify("Address changed");
  }
  const code = (icon: React.ReactNode, label: string, text: string) => (
    <Section icon={icon} label={label} actions={<Button variant="ghost" onClick={() => void copyLink(text, "Code copied")}><Code size={14} /> Copy code</Button>}>
      <code className={`mt-3 ${LINE}`}>{text}</code>
    </Section>
  );
  return (
    <div className="w-full max-w-[720px] space-y-9 px-(--gutter) py-5 md:py-6">
      <Section icon={<LinkIcon size={14} />} label="Link">
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className={`min-w-0 basis-60 ${LINE}`}>{link}</span>
          <Button variant="ghost" onClick={() => void copyLink(link)}><LinkIcon size={14} /> Copy link</Button>
          <Button variant="ghost" onClick={() => window.open(link, "_blank", "noopener")}><ExternalLink size={14} /> Open</Button>
          <Button variant="ghost" onClick={() => void rename()}><Pencil size={14} /> Address</Button>
        </div>
      </Section>
      {code(<Globe size={14} />, "Website embed", `<div data-flexmatica-form="${form.key}"></div>\n${script}`)}
      {code(<ExternalLink size={14} />, "Website popup", `<button data-flexmatica-popup="${form.key}">Contact us</button>\n${script}`)}
      <Section icon={<QrIcon size={14} />} label="QR code"><Qr text={`${link}?via=qr`} name={form.key} /></Section>
    </div>
  );
}

function Qr({ text, name }: { text: string; name: string }) {
  const { size, d } = useMemo(() => {
    const m = create(text, { errorCorrectionLevel: "M" }).modules;
    let path = "";
    for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) path += `M${x + 2} ${y + 2}h1v1h-1z`;
    return { size: m.size + 4, d: path };
  }, [text]);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${d}"/></svg>`;
  const save = (href: string, ext: string) => Object.assign(document.createElement("a"), { href, download: `${name}.${ext}` }).click();
  function png() {
    const img = new Image();
    img.onload = () => {
      const c = Object.assign(document.createElement("canvas"), { width: 1200, height: 1200 });
      const g = c.getContext("2d")!;
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 0, 0, 1200, 1200);
      save(c.toDataURL("image/png"), "png");
    };
    img.src = `data:image/svg+xml,${encodeURIComponent(svg.replace("<svg ", '<svg width="1200" height="1200" '))}`;
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-5">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code" shapeRendering="crispEdges" className="size-36 rounded-md bg-white shadow-chip"><path d={d} fill="#000" /></svg>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={png}><Download size={14} /> PNG</Button>
        <Button variant="ghost" onClick={() => save(`data:image/svg+xml,${encodeURIComponent(svg)}`, "svg")}><Download size={14} /> SVG</Button>
      </div>
    </div>
  );
}

// A client's form ----------------------------------------------------------------------------------------------------------------

export type Request = { id: string; token: string; form_id: string; sent_at: string; emailed: boolean; opened_at: string | null; answered_at: string | null; companies: { id: string; name: string } | null; contacts: { name: string } | null };
export const REQUEST = "id, token, form_id, sent_at, emailed, opened_at, answered_at, companies(id, name), contacts(name)";
export const requestState = (r: Pick<Request, "answered_at" | "opened_at" | "emailed">): { label: string; tone: Tone } => (r.answered_at ? { label: "Submitted", tone: "green" } : r.opened_at ? { label: "Opened", tone: "sky" } : r.emailed ? { label: "Sent", tone: "gray" } : { label: "Link ready", tone: "amber" });

/** Who has the form, and the switch that sends it by itself. */
export function ShareClient({ form, live, onAuto }: { form: { id: string; auto_send: boolean }; live: boolean; onAuto: (on: boolean) => void }) {
  const { sb, ws } = useApp();
  const [sending, setSending] = useState(false);
  const list = useLoad(async () => must(await sb.from("form_requests").select(REQUEST).eq("workspace_id", ws.id).eq("form_id", form.id).order("sent_at", { ascending: false }).limit(200)) as unknown as Request[], `${ws.id}:requests:${form.id}`);
  const send = <Button disabled={!live} onClick={() => setSending(true)}><Send size={14} /> Send to client</Button>;
  async function withdraw(r: Request) {
    if (!(await askConfirm(`Withdraw the form from “${r.companies?.name ?? "this client"}”?`, { body: "The link will stop working, and unfinished answers will be deleted.", ok: "Withdraw", danger: true }))) return;
    if (await attempt(() => sb.from("form_requests").delete().eq("id", r.id).select("id"))) list.reload();
  }
  return (
    <div className="w-full max-w-[860px] space-y-9 px-(--gutter) py-5 md:py-6">
      <Section icon={<CreditCard size={14} />} label="Automatic sending">
        <div className="mt-2 flex min-h-9 items-center gap-3"><span className="flex-1">After the first payment of a client</span><Switch label="After the first payment" on={form.auto_send} onChange={onAuto} /></div>
      </Section>
      <Section icon={<Building size={14} />} label="Recipients" count={list.data?.length || undefined} actions={list.data?.length ? send : undefined}>
        {list.error ? <ErrorNote message={list.error} /> : null}
        {!list.data ? <Loading /> : !list.data.length ? <Empty compact figure="dish" title="No recipients yet" action={send} /> : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left">
              <thead><tr><Th icon={<Building size={13} />}>Client</Th><Th icon={<UserIcon size={13} />}>Person</Th><Th icon={<CircleDashed size={13} />}>Status</Th><Th icon={<Send size={13} />}>Sent</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>
                {list.data.map((r) => {
                  const s = requestState(r);
                  return (
                    <tr key={r.id}>
                      <Td><span className="font-medium wrap-anywhere">{r.companies?.name}</span></Td>
                      <Td>{r.contacts?.name ?? blank}</Td>
                      <Td><Badge tone={s.tone}>{s.label}</Badge></Td>
                      <Td><span className="whitespace-nowrap tabular-nums">{when(r.answered_at ?? r.sent_at)}</span></Td>
                      <Td>{r.answered_at ? null : <span className="flex justify-end"><IconButton label="Copy link" align="end" onClick={() => void copyLink(requestLink(r.token))}><LinkIcon size={14} /></IconButton><IconButton label="Withdraw" align="end" onClick={() => void withdraw(r)}><Trash size={14} /></IconButton></span>}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {sending ? <SendForm form={form.id} onClose={() => setSending(false)} onSent={list.reload} /> : null}
    </div>
  );
}

/** Sends a client form to one client: by email when that's set up, else its link is ready to copy. */
export function SendForm({ form, client: known, onClose, onSent }: { form?: string; client?: RecordName; onClose: () => void; onSent: () => void }) {
  const { sb, ws } = useApp();
  const mail = useMail();
  const [client, setClient] = useState<RecordName | null>(known ?? null);
  const [pick, setPick] = useState(form ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const forms = useLoad(async () => (form ? [] : (must(await sb.from("forms").select("id, name").eq("workspace_id", ws.id).eq("kind", "client").eq("is_template", false).gt("version", 0).order("created_at")) as { id: string; name: string }[])), `${ws.id}:client-forms`);
  const which = pick || forms.data?.[0]?.id || "";
  async function send() {
    if (busy) return;
    if (!client) return setError("Client required");
    if (!which) return setError("Published client form required");
    setBusy(true);
    const { data, error: failed } = await sb.rpc("form_send", { p_form: which, p_company: client.id });
    setBusy(false);
    if (failed) return setError(plainError(failed.message, "Couldn't send it"));
    const r = data as { token: string; emailed: boolean; email: string | null };
    onSent();
    if (r.emailed) { notify(`Sent to ${r.email}`, { label: "Copy link", run: () => void copyLink(requestLink(r.token)) }); return onClose(); }
    setLink(requestLink(r.token));
  }
  if (link)
    return (
      <Modal title="Link for the client" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Done</Button><Button onClick={() => void copyLink(link)}><LinkIcon size={14} /> Copy link</Button></>}>
        <p className="text-[12px] wrap-anywhere text-muted select-all">{link}</p>
        {mail ? <p className="text-[12px] text-muted">This client has no email address.</p> : null}
      </Modal>
    );
  return (
    <Modal title="Send form" onClose={onClose} submit locked={busy} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void send()}><Send size={14} /> Send form</Button></>}>
      {form ? null : !forms.data ? <Loading /> : forms.data.length ? (
        <div role="radiogroup" aria-label="Form" className="space-y-0.5">
          {forms.data.map((f) => <button key={f.id} type="button" role="radio" aria-checked={f.id === which} onClick={() => setPick(f.id)} className={`flex min-h-9 w-full items-center gap-2 rounded-md px-3 text-left text-[13px] ${f.id === which ? "bg-hover font-medium shadow-[inset_0_0_0_1.5px_var(--accent-9)]" : "hover:bg-hover"}`}>{f.name}</button>)}
        </div>
      ) : <Empty compact figure="format" title="No client forms" action={<Link href="/forms" className="inline-flex min-h-8 items-center gap-1.5 text-[13px] underline"><Plus size={14} /> New form</Link>} />}
      {known ? null : <Field icon={<Building />} label="Client"><RecordPicker sb={sb} wsId={ws.id} type="company" value={client} onChange={(c) => { setClient(c); setError(""); }} placeholder="Client name" autoFocus /></Field>}
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}
