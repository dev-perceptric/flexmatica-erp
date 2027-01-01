"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMail } from "../Db";
import { Select } from "../Select";
import { notify } from "../Undo";
import { readBrand, type Look } from "@/lib/brand";
import { Building, Calendar, Check, CircleAlert, Globe, Hourglass, LinkIcon, Mail, Pencil, Send, Signature as Pen, User, X } from "../Icons";
import { Modal } from "../Overlay";
import { Button, Field, Property, Section, Soft, timeAgo, useApp, when } from "../ui";
import { attempt, copyLink, type Signature } from "./quoteBits";
import type { Person } from "./Signatories";

// What a sent quote and a sent invoice share: the window after sending, and their short lists of facts.

export function LinkDialog({ noun, title, link, person, onClose }: { noun: "quote" | "invoice" | "contract"; title: string; link: string; person?: { name: string; email: string | null }; onClose: () => void }) {
  const { ws } = useApp();
  const emailed = useMail();
  const name = { quote: "Quote", invoice: "Invoice", contract: "Contract" }[noun];
  const first = person?.name.split(" ")[0] ?? "";
  const mail = `mailto:${encodeURIComponent(person?.email ?? "")}?subject=${encodeURIComponent(`${title} from ${ws.name}`)}&body=${encodeURIComponent(`Hi ${first},\n\nPlease find your ${noun} here:\n${link}\n\nKind regards,\n${ws.name}`)}`;
  return (
    <Modal
      title={emailed ? `${name} sent` : `${name} link`}
      onClose={onClose}
      submit
      footer={
        emailed ? (
          <>
            <Button variant="ghost" onClick={() => void copyLink(link)}>
              <LinkIcon size={14} /> Copy link
            </Button>
            <Button onClick={onClose}>
              <Check size={14} /> Done
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => window.location.assign(mail)}>
              <Mail size={14} /> Draft email
            </Button>
            <Button onClick={() => void copyLink(link)}>
              <LinkIcon size={14} /> Copy link
            </Button>
          </>
        )
      }
    >
      <div className="space-y-0.5">
        <Property icon={<User />} label="Recipient">
          <span className="wrap-anywhere">{person?.name ?? title}</span>
        </Property>
        {person?.email ? (
          <Property icon={<Mail />} label="Email">
            <span className="wrap-anywhere">{person.email}</span>
          </Property>
        ) : null}
        <Property icon={<LinkIcon />} label="Link">
          <span className="py-1.5 wrap-anywhere text-muted select-all">{link}</span>
        </Property>
      </div>
    </Modal>
  );
}

/** Short lines with an icon each, and how long ago on the right when there's a time. */
export const Facts = ({ rows }: { rows: [React.ReactNode, string | null, string?][] }) => (
  <ul className="mt-1">
    {rows.map(([icon, text, at], i) =>
      text ? (
        <li key={i} className="flex min-h-8 items-center gap-2 [&_svg]:size-4 [&_svg]:text-faint">
          {icon}
          <span className="min-w-0 flex-1 wrap-anywhere"><Soft text={text} /></span>
          {at ? <span className="text-muted" title={when(at)}>{timeAgo(at)}</span> : null}
        </li>
      ) : null,
    )}
  </ul>
);

/** The states of an email that reached nobody. */
export const LOST = ["failed", "bounced", "spam"];
/** What an email that reached nobody is called in a history. */
export const lostWords = (e: { state: string; to_email: string }) => (e.state === "spam" ? `Marked as spam by ${e.to_email}` : `Not delivered to ${e.to_email}`);
/** What can go out once more as it was: mail_repeats in db/064_events_care.sql. */
const REPEATS = ["receipt", "refund", "quote_paid", "quote_signed", "quote_copy", "quote_ready", "agreement_copy"];
type Mailed = { id: string; kind: string; to_email: string; state: string; created_at: string };
/** The email to warn about, from the oldest to the newest. While something is still asked of the client that's the last one. After
 *  that it's a receipt or a signed copy that didn't arrive, until one like it went again. */
export function lostOf<E extends Mailed>(emails: E[], open: boolean): (E & { repeats: boolean }) | null {
  const last = emails.at(-1);
  if (open && last && LOST.includes(last.state) && !REPEATS.includes(last.kind)) return { ...last, repeats: false };
  const copy = emails.findLast((e) => LOST.includes(e.state) && REPEATS.includes(e.kind) && !emails.some((n) => n.kind === e.kind && !LOST.includes(n.state) && n.created_at > e.created_at));
  return copy ? { ...copy, repeats: true } : null;
}
/** Says that an email reached nobody. `again` sends what was asked; a receipt or a signed copy goes once more as it was. */
export function LostNote({ lost, client, className = "", busy, again, reload }: { lost: Mailed & { repeats: boolean }; client: string; className?: string; busy?: boolean; again?: () => void; reload: () => void }) {
  const { sb } = useApp();
  const router = useRouter();
  const canMail = useMail();
  const [going, setGoing] = useState(false);
  async function repeat() {
    if (going) return;
    setGoing(true);
    const r = await attempt(() => sb.rpc("mail_again", { p_id: lost.id }), "Couldn't send the email");
    setGoing(false);
    if (!r) return;
    notify(`Email sent to ${r.data as string}`);
    reload();
  }
  const send = lost.repeats ? () => void repeat() : lost.state === "spam" ? undefined : again;
  return (
    <section role="alert" aria-label="Undelivered email" className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-danger-soft px-4 py-3 ${className}`}>
      <CircleAlert size={18} className="text-danger" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium">{lost.state === "spam" ? "Email marked as spam" : "Email not delivered"}</p>
        <p className="wrap-anywhere text-body">{lost.state === "spam" ? `${lost.to_email} marked it as spam and gets no more emails. Please contact them another way.` : `${lost.to_email} did not accept it. Please check the address.`}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" className="!bg-panel" onClick={() => router.push(`/clients/${client}`)}>
          <Building size={14} /> Open client
        </Button>
        {canMail && send ? (
          <Button busy={busy || going} onClick={send}>
            <Send size={14} /> Send again
          </Button>
        ) : null}
      </div>
    </section>
  );
}

// What a sent quote and a sent contract keep about the people who sign it (db/057_contract_care.sql). Ones from before that have
// none of it.
type Asked = { name: string; email: string | null };
/** A signature that stopped counting, because the document was edited or the other one declined. */
type Withdrawn = { version: number; name: string; at?: string; off: string; why: "edited" | "declined"; by?: string };
export type Care = {
  asked: { first?: Asked; second?: Asked } | null;
  kept: { client: string | null; agency: string | null; logo: string | null; brand: object | null } | null;
  withdrawn: Withdrawn[];
  viewed2_at: string | null;
};
export const CARE = "asked, kept, withdrawn, viewed2_at";
/** The names and looks a document shows: its own once it's signed, and today's until then. */
export const shownAs = (kept: Care["kept"], now: { agency: string; client: string; logo: string | null; look: Look | null }) => (kept ? { agency: kept.agency ?? now.agency, client: kept.client ?? now.client, logo: kept.logo, look: kept.brand ? readBrand(kept.brand) : null } : now);
/** The lines of a document's history about signatures that no longer count. */
export const withdrawnSteps = (list: Withdrawn[]) =>
  list.flatMap((w) => [
    { at: w.at ?? null, text: `Version ${w.version} signed by ${w.name}`, icon: <Pen /> },
    { at: w.off, text: `Signature of ${w.name} ${w.why === "edited" ? "removed for a new version" : "ended, as the other signatory declined"}${w.by ? ` by ${w.by}` : ""}`, icon: <X /> },
  ]);

/** The person's address was changed after the link went to the old one. Nothing is sent again by itself. */
export function AddressNote({ asked, now, busy, again }: { asked?: Asked; now?: Person; busy: boolean; again?: () => void }) {
  if (!asked?.email || !now?.email || asked.email.toLowerCase() === now.email.toLowerCase()) return null;
  return (
    <section aria-label="Changed email address" className="mb-6 flex max-w-[1240px] flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-panel px-4 py-3">
      <CircleAlert size={18} className="text-muted" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium">Email address changed</p>
        <p className="wrap-anywhere text-body">The link went to {asked.email}. {now.name} now has {now.email}.</p>
      </div>
      {again ? (
        <Button busy={busy} onClick={again}>
          <Send size={14} /> Send again
        </Button>
      ) : null}
    </section>
  );
}

/** Someone else signs second. What the first person signed stays as it is. */
export function ChangeSecond({ kind, id, people, first, second, onClose, onDone }: { kind: "quote" | "agreement"; id: string; people: Person[]; first: string | null; second: string | null; onClose: () => void; onDone: () => void }) {
  const { sb } = useApp();
  const can = people.filter((p) => p.email && p.id !== first && p.id !== second);
  const [to, setTo] = useState(can[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (busy || !to) return;
    setBusy(true);
    const done = await attempt(() => sb.rpc("second_change", { p_kind: kind, p_id: id, p_contact: to }), "Couldn't change the signatory");
    setBusy(false);
    if (!done) return;
    notify(`Second signatory: ${done.data as string}`);
    onDone();
  }
  return (
    <Modal title="Second signatory" onClose={onClose} submit footer={<Button busy={busy} disabled={!to} onClick={() => void save()}><Check size={14} /> Save</Button>}>
      {can.length ? (
        <Field icon={<Pen />} label="New signatory">
          <Select className="w-full" ariaLabel="New signatory" value={to} onChange={setTo} options={can.map((p) => ({ value: p.id, label: p.name, hint: p.email! }))} />
        </Field>
      ) : null}
      <p className="mt-3 text-[13px] text-muted">{can.length ? "The link of the previous person stops working. The first signature stays." : "Nobody else at this client has an email address. Please add the person to the client first."}</p>
    </Modal>
  );
}

/** Who signed, when and from where. `next` is the second person while their signature is missing. */
export function SignatureParts({ of, next, onChange }: { of: [Pick<Signature, "name" | "email" | "ip"> | null, string | null][]; next: string | null; onChange?: () => void }) {
  const done = of.filter((x): x is [NonNullable<(typeof x)[0]>, string | null] => Boolean(x[0]));
  const two = done.length > 1 || next;
  return (
    <>
      {done.map(([s, at], i) => (
        <Section key={i} icon={<Pen />} label={!two ? "Signature" : i ? "Second signature" : "First signature"}>
          <Facts rows={[[<User key="n" />, s.name], [<Mail key="e" />, s.email], [<Calendar key="d" />, at ? when(at) : null], [<Globe key="i" />, s.ip]]} />
        </Section>
      ))}
      {next ? (
        <Section icon={<Pen />} label="Second signature" actions={onChange ? <Button variant="plain" onClick={onChange}><Pencil size={14} /> Change</Button> : null}>
          <Facts rows={[[<User key="n" />, next], [<Hourglass key="p" />, "Pending"]]} />
        </Section>
      ) : null}
    </>
  );
}
