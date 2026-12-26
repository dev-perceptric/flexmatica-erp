"use client";

import { useMail } from "../Db";
import { Calendar, Check, Globe, Hourglass, LinkIcon, Mail, Signature as Pen, User } from "../Icons";
import { Modal } from "../Overlay";
import { Button, Property, Section, Soft, timeAgo, useApp, when } from "../ui";
import { copyLink, type Signature } from "./quoteBits";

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

/** Who signed, when and from where. `next` is the second person while their signature is missing. */
export function SignatureParts({ of, next }: { of: [Pick<Signature, "name" | "email" | "ip"> | null, string | null][]; next: string | null }) {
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
        <Section icon={<Pen />} label="Second signature">
          <Facts rows={[[<User key="n" />, next], [<Hourglass key="p" />, "Pending"]]} />
        </Section>
      ) : null}
    </>
  );
}
