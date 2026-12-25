// A meeting as a calendar file (RFC 5545) and as a Google Calendar link. No imports, so tests load it directly.

export type CalendarEvent = { uid: string; title: string; start: string; end: string; where: string; notes: string; /** Goes up each time it moves, so a calendar replaces the old one. */ sequence: number; cancelled?: boolean };

const LINE_OCTETS = 75;
const encoder = new TextEncoder();
const stamp = (iso: string) => new Date(iso).toISOString().replace(/-|:|\.\d+/g, "");
const text = (v: string) => v.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r\n?|\n/g, "\\n");

/** One line folded at 75 octets, never inside a character. */
function fold(line: string): string {
  const out: string[] = [];
  let [cur, size] = ["", 0];
  for (const ch of line) {
    const n = encoder.encode(ch).length;
    // Lines after the first start with a space, which counts.
    if (size + n > (out.length ? LINE_OCTETS - 1 : LINE_OCTETS)) {
      out.push(cur);
      [cur, size] = ["", 0];
    }
    cur += ch;
    size += n;
  }
  return [...out, cur].join("\r\n ");
}

type Who = { name: string; email: string };
/** How an email carries it (RFC 5546). REQUEST and CANCEL are between an organizer and one guest, who said yes by booking. */
export type Invite = { method: "REQUEST" | "CANCEL" | "PUBLISH"; organizer?: Who; attendee?: Who };
/** A name inside quotes, where a quote or a line break would end it. */
const named = (w: Who) => `CN="${w.name.replace(/["\r\n]/g, " ").trim()}"`;

export function eventIcs(e: CalendarEvent, now = new Date().toISOString(), invite?: Invite): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Flexmatica//Meetings//EN",
    "CALSCALE:GREGORIAN",
    ...(invite ? [`METHOD:${invite.method}`] : []),
    "BEGIN:VEVENT",
    `UID:${e.uid}`,
    `DTSTAMP:${stamp(now)}`,
    `SEQUENCE:${e.sequence}`,
    `DTSTART:${stamp(e.start)}`,
    `DTEND:${stamp(e.end)}`,
    `SUMMARY:${text(e.title)}`,
    ...(invite?.organizer ? [`ORGANIZER;${named(invite.organizer)}:mailto:${invite.organizer.email}`] : []),
    ...(invite?.attendee ? [`ATTENDEE;${named(invite.attendee)};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${invite.attendee.email}`] : []),
    `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    ...(e.where ? [`LOCATION:${text(e.where)}`] : []),
    ...(e.notes ? [`DESCRIPTION:${text(e.notes)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

export const googleLink = (e: Pick<CalendarEvent, "title" | "start" | "end" | "where" | "notes">) =>
  `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${stamp(e.start)}/${stamp(e.end)}`, details: e.notes, location: e.where })}`;
