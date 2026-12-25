// What a meeting link shows (docs/logic.md, section 9), shared by the public pages, the calendar file and the team's screens.

import type { CalendarEvent } from "./ics.ts";

export type Place = "phone" | "video" | "address";
/** What the page behind a booking link gets: book_open in db/005_meetings.sql. */
export type OpenLink = { agency: string; logo: string | null; title: string; description: string; minutes: number; place: Place; place_at: string; mine: boolean };
/** What a booked meeting's private link gets: meeting_open. */
export type OpenMeeting = {
  agency: string;
  logo: string | null;
  title: string;
  minutes: number;
  start: string;
  end: string;
  moves: number;
  state: "booked" | "now" | "past" | "cancelled";
  place: Place;
  place_at: string;
  phone: string | null;
  /** The host still takes meetings. */
  movable: boolean;
  /** The booking link it came from, while that's on. */
  slug: string | null;
};
export const PLACE: Record<Place, string> = { phone: "Phone call", video: "Video call", address: "In person" };

/** The meeting for the visitor's calendar. `link` is their private page. */
export const calendarEvent = (m: OpenMeeting, token: string, link: string): CalendarEvent => ({
  // The token opens the meeting, so the calendar's own name for it is only a part of it.
  uid: `${token.slice(0, 16)}@flexmatica`,
  title: `${m.title} with ${m.agency}`,
  start: m.start,
  end: m.end,
  where: m.place === "phone" ? (m.phone ? `Phone call to ${m.phone}` : "Phone call") : m.place_at,
  notes: `Reschedule or cancel: ${link}`,
  sequence: m.moves,
  cancelled: m.state === "cancelled",
});
/** A booking link's address, from a name typed for it. */
export const slugFrom = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").slice(0, 50);
export const slugOk = (s: string) => /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(s);
