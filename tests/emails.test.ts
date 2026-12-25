import assert from "node:assert/strict";
import { test } from "node:test";
import { emailHtml, emailText, letter, sender, subject, type Facts, type Mail } from "../src/lib/emails.ts";
import type { OpenMeeting } from "../src/lib/meetings.ts";

const BASE = "https://app.example.test";
const mail = (kind: string, more: Partial<Mail> = {}): Mail => ({ id: "e", kind, to: "ana@client.test", name: "Ana", reply: "sam@agency.test", data: {}, tries: 1, made: "2026-12-14T12:00:00Z", workspace: "w", agency: "Bright Search", logo: null, company: "c", client: "Harbor Law", quote: null, bill: "BILL", meeting: null, ...more });
const bill = (more = {}): Facts["bill"] => ({ agency: "Bright Search", logo: null, mine: false, client: "Harbor Law", status: "active", ending: false, currency: "USD", monthly: 180000, next_on: "2027-01-10", failure: "Card declined: insufficient funds", card: { brand: "visa", last4: "4242", exp_month: 1, exp_year: 2030 }, terms: { owed: 180000, ready: true, started: false, statement: "" }, change: null, services: [], invoices: [], ...more });
const meeting: OpenMeeting = { agency: "Bright Search", logo: null, title: "Intro call", minutes: 30, start: "2026-12-16T15:00:00Z", end: "2026-12-16T15:30:00Z", moves: 0, state: "booked", place: "video", place_at: "https://meet.example.test/x", phone: null, movable: true, slug: "intro" };
const guest: NonNullable<Mail["meeting"]> = { token: "t".repeat(64), moves: 0, name: "Lee Park", email: "lee@client.test", phone: null, note: "", timezone: "Asia/Tokyo", host: "sam@agency.test", host_timezone: "America/New_York", by: null };

test("a failed card says what comes next, and nothing once it's paid", () => {
  const next = letter(mail("card_failed", { data: { next: "2026-12-17" } }), { bill: bill() }, BASE)!;
  assert.match(emailText(mail("card_failed"), next), /We will try the same card again on December 17, 2026/);
  assert.match(emailText(mail("card_failed"), next), /Update card: https:\/\/app\.example\.test\/b\/BILL/);
  assert.match(letter(mail("card_failed", { data: { next: null } }), { bill: bill() }, BASE)!.parts.map((p) => ("text" in p ? p.text : "")).join(), /A new card is required/);
  assert.equal(letter(mail("card_failed"), { bill: bill({ failure: null }) }, BASE), null);
  assert.equal(letter(mail("card_failed"), { bill: bill({ terms: { owed: 0 } }) }, BASE), null);
});

test("an email that is no longer true isn't written", () => {
  assert.equal(letter(mail("price_lower", { data: { was: 180000 } }), { bill: bill() }, BASE), null, "raised back");
  assert.equal(letter(mail("price_change", { data: { change: "x" } }), { bill: bill() }, BASE), null, "taken back");
  assert.equal(letter(mail("amount_notice", { data: { was: 1, on: "2027-01-10" } }), { bill: bill({ status: "paused" }) }, BASE), null, "paused");
  assert.equal(letter(mail("meeting_booked", { meeting: { ...guest, moves: 1 }, data: { moves: 0 } }), { meeting }, BASE), null, "moved since");
  assert.equal(letter(mail("meeting_reminder", { meeting: guest, data: { moves: 0 } }), { meeting: { ...meeting, state: "cancelled" } }, BASE), null, "cancelled since");
  assert.equal(letter(mail("invite"), {}, BASE), null, "its link is gone");
  assert.equal(letter(mail("quote", { quote: { id: "q", number: 1, title: "T", version: 1, token: "t" } }), { quote: { state: "updating" } }, BASE), null, "withdrawn");
});

test("each side reads a meeting in its own time zone", () => {
  const booked = (kind: string) => { const m = mail(kind, { meeting: guest, data: { moves: 0 } }); return emailText(m, letter(m, { meeting }, BASE)!); };
  assert.match(booked("meeting_booked"), /Thursday, December 17, 2026\nTime: 12:00.AM to 12:30.AM \(Asia\/Tokyo\)/);
  assert.match(booked("team_booked"), /Wednesday, December 16, 2026\nTime: 10:00.AM to 10:30.AM \(America\/New York\)/);
});

test("nothing typed by a person can change an email's sender, subject or page", () => {
  const m = mail("price_lower", { agency: 'A "B" <x@evil.test>\r\nBcc: y@evil.test', data: { was: 200000 } });
  const l = letter(m, { bill: bill() }, BASE)!;
  assert.equal(sender(m, "n@app.test"), '"A B x@evil.testBcc: y@evil.test" <n@app.test>');
  assert.doesNotMatch(subject(l), /[\r\n]/);
  assert.doesNotMatch(emailHtml(m, l, BASE), /<x@evil/);
});
