"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Branded } from "../Branded";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { Bell, Calendar, CalendarCheck, Check, CircleAlert, CreditCard, Download, ExternalLink, Eye, History, LinkIcon, Mail, Message, MoreHorizontal, Pencil, Receipt, Send, ShieldCheck, Undo, Unlink, Users, X } from "../Icons";
import { MovePaper } from "../MovePaper";
import { downloadPdf } from "../QuotePaper";
import { Menu } from "../RecordBits";
import { Badge, Button, Empty, ErrorNote, Loading, Page, Section, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { readBrand, type Look } from "@/lib/brand";
import { fmtDay } from "@/lib/format";
import { moveState, rowOf, type Draft } from "@/lib/moves";
import type { Move } from "@/lib/openQuote";
import { todayIn, type Line } from "@/lib/quotes";
import { MoveEditor, moveLink, STATES, StopField } from "./moveBits";
import { attempt, copyLink, type Signature } from "./quoteBits";
import { cardWords, MethodIcon, type Card } from "./payBits";
import { Facts, LOST, lostWords, SignatureParts } from "./sentBits";

type Email = { kind: string; to_email: string; state: string; created_at: string; sent_at: string | null };
type Full = {
  id: string; number: number; company_id: string; token: string; title: string; lines: Line[]; tax_bp: number; currency: string; status: string; start_on: string; expires_on: string | null; pay_by: string | null;
  created_at: string; sent_at: string | null; viewed_at: string | null; signed_at: string | null; declined_at: string | null; decline_reason: string | null; paid_at: string | null; signature: Signature | null;
  companies: { id: string; name: string; cards: Card | null }; contacts: { name: string; email: string | null } | null; billing_parts: { from_on: string } | null; emails: Email[];
  moves: { stop: Move["stop"]; ended_at: string | null; closed_at: string | null } | null;
};
type Loaded = { quote: Full | null; logo: string | null; look: Look | null };
const EMAIL: Record<string, string> = { quote: "Invitation", quote_reminder: "Reminder", quote_unpaid: "Payment method request", quote_paid: "Confirmation" };

/** One client who was moved in: what they see, where they stand, and the old payment. */
export function MoveScreen({ id }: { id: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const rec = useLoad(
    async (): Promise<Loaded> => {
      const [q, w] = await Promise.all([
        sb.from("quotes").select("id, number, company_id, token, title, lines, tax_bp, currency, status, start_on, expires_on, pay_by, created_at, sent_at, viewed_at, signed_at, declined_at, decline_reason, paid_at, signature, companies(id, name, cards(kind, brand, last4)), contacts!quotes_contact_fkey(name, email), billing_parts(from_on), emails(kind, to_email, state, created_at, sent_at), moves(stop, ended_at, closed_at)").eq("id", id).eq("workspace_id", ws.id).eq("starts", "day").maybeSingle(),
        sb.from("workspaces").select("logo, brand").eq("id", ws.id).single(),
      ]);
      const error = q.error ?? w.error;
      if (error) throw new Error(error.message);
      return { quote: q.data as unknown as Full | null, logo: w.data!.logo, look: Object.keys(w.data!.brand as object).length ? readBrand(w.data!.brand) : null };
    },
    `move:${id}`,
    `scr:${ws.id}:move:${id}`,
  );
  const crumbs = [{ label: "Clients", onClick: () => router.push("/clients") }, { label: "Moved clients", onClick: () => router.push("/clients/moves") }];
  if (!rec.data?.quote?.moves)
    return (
      <Page icon={<Users size={14} />} title={rec.data ? "Not found" : ""} crumbs={crumbs}>
        {rec.error ? <ErrorNote message={rec.error} /> : rec.data ? <Empty figure="query" title="Client not found" action={<Button onClick={() => router.push("/clients/moves")}>Moved clients</Button>} /> : <Loading shape="record" />}
      </Page>
    );
  return <Shown q={rec.data.quote} m={rec.data.quote.moves} data={rec.data} crumbs={crumbs} reload={rec.reload} />;
}

function Shown({ q, m, data, crumbs, reload }: { q: Full; m: NonNullable<Full["moves"]>; data: Loaded; crumbs: { label: string; onClick: () => void }[]; reload: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const canMail = useMail();
  const admin = ws.role !== "member";
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [stop, setStop] = useState(m.stop);
  const state = moveState(q, Boolean(m.closed_at), todayIn(ws.timezone));
  const unsigned = state === "sent" || state === "viewed" || state === "changes" || (state === "expired" && q.status !== "signed");
  const waiting = state !== "ready" && state !== "closed" && state !== "changes";
  const link = moveLink(q.token);
  const on = q.billing_parts?.from_on ?? q.start_on;
  const run = async (what: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    const ok = await what();
    setBusy(false);
    if (ok) reload();
    return Boolean(ok);
  };
  const remind = () => run(async () => {
    const r = await attempt(() => sb.rpc("moves_remind", { p_ws: ws.id, p_quotes: [q.id] }), "Couldn't send the email");
    if (r) notify((r.data as number) ? `Email sent to ${q.contacts?.email}` : "Already emailed within the last day");
    return r;
  });
  const ended = (yes: boolean) => run(async () => {
    const r = await attempt(() => sb.rpc("moves_ended", { p_ws: ws.id, p_quotes: [q.id], p_on: yes }));
    if (r) notify(`Old payment marked as ${yes ? "ended" : "active"}`);
    return r;
  });
  const withdraw = async () => {
    if (!(await askConfirm(`Withdraw the invitation of ${q.companies.name}?`, { body: "The client page closes. The current payment is not affected.", ok: "Withdraw", danger: true }))) return;
    if (await attempt(() => sb.rpc("moves_withdraw", { p_ws: ws.id, p_quotes: [q.id] }), "Couldn't withdraw it")) {
      notify("Invitation withdrawn");
      router.push("/clients/moves");
    }
  };
  const save = async (d: Draft) => {
    const ok = await run(async () => {
      const r = await attempt(() => sb.rpc("move_change", { p_quote: q.id, p_row: { ...rowOf(d, q.tax_bp), stop } }), "Couldn't save the changes");
      if (r) notify(canMail ? `New version sent to ${d.email.trim()}` : "New version ready at the same link");
      return r;
    });
    if (ok) setEditing(false);
  };
  const emails = q.emails.filter((e) => e.state !== "skipped" && !e.kind.startsWith("team_"));
  const failed = (e: Email) => LOST.includes(e.state);
  const last = [...emails].sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);
  const steps = [
    { at: q.sent_at, text: "Invited", icon: <Send /> },
    { at: q.viewed_at, text: "Viewed", icon: <Eye /> },
    { at: q.declined_at, text: "Change requested", icon: <Message /> },
    { at: q.signed_at, text: "Confirmed", icon: <ShieldCheck /> },
    { at: q.paid_at, text: "Payment method saved", icon: <CreditCard /> },
    { at: m.ended_at, text: "Old payment ended", icon: <Unlink /> },
    { at: m.closed_at, text: "Withdrawn", icon: <X /> },
    ...emails.map((e) => ({ at: e.sent_at ?? e.created_at, text: failed(e) ? lostWords(e) : `${EMAIL[e.kind] ?? "Email"} to ${e.to_email}`, icon: failed(e) ? <CircleAlert /> : <Mail /> })),
  ].filter((s): s is { at: string; text: string; icon: React.JSX.Element } => Boolean(s.at)).sort((a, b) => a.at.localeCompare(b.at));
  const card = q.companies.cards;
  const first: Draft = { key: q.id, client: q.companies.name, person: q.contacts?.name ?? "", email: q.contacts?.email ?? "", on: q.start_on, items: q.lines.map((l) => ({ id: l.id, name: l.name, price: l.price })) };
  return (
    <Page
      crumbs={crumbs}
      icon={<Users size={14} />}
      title={q.companies.name}
      badge={<Badge tone={STATES[state].tone}>{STATES[state].label}</Badge>}
      flush
      actions={
        <>
          <Menu
            label="More actions"
            icon={<MoreHorizontal size={16} />}
            items={[
              ...(waiting ? [{ label: "Client page", icon: <ExternalLink size={14} />, onClick: () => void window.open(link, "_blank", "noopener") }] : []),
              ...(waiting && canMail && admin ? [{ label: "Send reminder", icon: <Bell size={14} />, onClick: () => void remind() }] : []),
              ...(state !== "changes" && state !== "expired" ? [{ label: "Download PDF", icon: <Download size={14} />, onClick: () => downloadPdf(q.token) }] : []),
              ...(admin && m.ended_at ? [{ label: "Old payment active", icon: <Undo size={14} />, onClick: () => void ended(false) }] : []),
              ...(admin && state !== "ready" && state !== "closed" ? [{ label: "Withdraw", icon: <X size={14} />, danger: true, onClick: () => void withdraw() }] : []),
            ]}
          />
          {admin && unsigned ? (
            <Button variant={state === "changes" ? "primary" : "ghost"} onClick={() => { setStop(m.stop); setEditing(true); }}>
              <Pencil size={14} /> Edit
            </Button>
          ) : null}
          {waiting ? (
            <Button onClick={() => void copyLink(link)}>
              <LinkIcon size={14} /> Copy link
            </Button>
          ) : state === "ready" ? (
            <Button variant="ghost" onClick={() => router.push(`/clients/${q.company_id}/billing`)}>
              <Receipt size={14} /> Client billing
            </Button>
          ) : null}
        </>
      }
    >
      <div className="min-h-full bg-canvas px-(--gutter) py-6">
        {waiting && last && failed(last) ? (
          <Strip tone="danger" title={last.state === "spam" ? "Email marked as spam" : "Email not delivered"} text={last.state === "spam" ? `${last.to_email} marked it as spam and gets no more emails.` : `${last.to_email} did not accept it. Please check the address.`}>
            {admin && unsigned ? <Button onClick={() => setEditing(true)}><Pencil size={14} /> Edit</Button> : null}
          </Strip>
        ) : null}
        {state === "ready" && m.stop === "agency" && !m.ended_at ? (
          <Strip title="Old payment still active" text={`Payments here start on ${fmtDay(on, { year: true })}. Please end the old payment before that day.`}>
            {admin ? <Button busy={busy} onClick={() => void ended(true)}><Check size={14} /> Mark as ended</Button> : null}
          </Strip>
        ) : null}
        <div className="grid max-w-[1240px] gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10">
          <aside className="space-y-8 lg:order-2">
            {state === "changes" ? (
              <Section icon={<Message />} label="Requested change">
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-body">{q.decline_reason ?? "Not provided"}</p>
              </Section>
            ) : null}
            <Section icon={<CreditCard />} label="Payment">
              <Facts rows={[
                [<CalendarCheck key="d" />, `First payment ${fmtDay(on, { year: true })}`],
                [<MethodIcon key="m" kind={card?.kind} />, state === "ready" && card ? cardWords(card) : state === "ready" ? "Payment method saved" : "Payment method missing"],
                [<Unlink key="o" />, m.ended_at ? "Old payment ended" : m.stop === "client" ? "Old payment cancelled by the client" : "Old payment to be ended by us"],
                [<Calendar key="e" />, waiting ? `Page open until ${fmtDay(q.status === "signed" ? q.pay_by : q.expires_on, { year: true })}` : null],
              ]} />
            </Section>
            <SignatureParts of={[[q.signature, q.signature?.at ?? q.signed_at]]} next={null} />
            <Section icon={<History />} label="Activity">
              <Facts rows={steps.map((s) => [s.icon, s.text, s.at])} />
            </Section>
          </aside>
          <Branded look={data.look}>
            <div className="min-w-0">
              <MovePaper q={{ agency: ws.name, logo: data.logo, client: q.companies.name, lines: q.lines, tax_bp: q.tax_bp, currency: q.currency }} move={{ on, stop: m.stop }} signed={q.status === "signed"} />
            </div>
          </Branded>
        </div>
      </div>
      {editing ? <MoveEditor first={first} taxBp={q.tax_bp} named title="Client details" note={state === "changes" ? q.decline_reason : null} busy={busy} ok={<><Send size={14} /> {canMail ? "Send new version" : "Save new version"}</>} extra={<StopField value={stop} onChange={setStop} />} onSave={(d) => void save(d)} onClose={() => setEditing(false)} /> : null}
    </Page>
  );
}

/** One thing to do, above everything else on the page. */
const Strip = ({ tone = "warning", title, text, children }: { tone?: "warning" | "danger"; title: string; text: string; children: React.ReactNode }) => (
  <section role="alert" aria-label={title} className={`mb-6 flex max-w-[1240px] flex-wrap items-center gap-x-4 gap-y-3 rounded-lg px-4 py-3 ${tone === "danger" ? "bg-danger-soft" : "bg-warning-soft"}`}>
    <CircleAlert size={18} className={tone === "danger" ? "text-danger" : "text-warning"} />
    <div className="min-w-0 flex-1 basis-56">
      <p className="font-medium">{title}</p>
      <p className="wrap-anywhere text-body">{text}</p>
    </div>
    {children}
  </section>
);
