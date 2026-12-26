"use client";

import { useMail } from "../Db";
import { Check, LinkIcon, Mail, User } from "../Icons";
import { Modal } from "../Overlay";
import { Button, Property, Soft, timeAgo, useApp, when } from "../ui";
import { copyLink } from "./quoteBits";

// What a sent quote and a sent invoice share: the window after sending, and their short lists of facts.

export function LinkDialog({ noun, title, link, person, onClose }: { noun: "quote" | "invoice"; title: string; link: string; person?: { name: string; email: string | null }; onClose: () => void }) {
  const { ws } = useApp();
  const emailed = useMail();
  const name = noun === "quote" ? "Quote" : "Invoice";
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
