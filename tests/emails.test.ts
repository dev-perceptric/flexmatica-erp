import assert from "node:assert/strict";
import { test } from "node:test";
import { emailHtml, emailText, fingerprinted, letter, sender, subject, type Facts, type Mail } from "../src/lib/emails.ts";
import type { OpenMeeting } from "../src/lib/meetings.ts";

const BASE = "https://app.example.test";
const mail = (kind: string, more: Partial<Mail> = {}): Mail => ({ id: "e", kind, to: "ana@client.test", name: "Ana", reply: "sam@agency.test", data: {}, tries: 1, made: "2026-12-14T12:00:00Z", workspace: "w", agency: "Bright Search", logo: null, company: "c", client: "Harbor Law", quote: null, bill: "BILL", meeting: null, ...more });
const bill = (more = {}): Facts["bill"] => ({ agency: "Bright Search", logo: null, mine: false, client: "Harbor Law", status: "active", ending: false, currency: "USD", monthly: 180000, repeats: [{ every: "month", amount: 180000, on: "2027-01-10" }], next_on: "2027-01-10", failure: "Card declined: insufficient funds", card: { brand: "visa", last4: "4242", exp_month: 1, exp_year: 2030 }, terms: { owed: 180000, ready: true, started: false, statement: "" }, change: null, services: [], invoices: [], ...more });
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
  assert.equal(sender(m), "A B x@evil.testBcc: y@evil.test");
  assert.doesNotMatch(subject(l), /[\r\n]/);
  assert.doesNotMatch(emailHtml(m, l, BASE), /<x@evil/);
});

test("a signed copy too large to attach is left out, and the email leads to it", () => {
  const m = mail("quote_paid", { bill: null, quote: { id: "q", number: 7, title: "SEO", token: "TOKEN" } as Mail["quote"] });
  const quote = { number: 7, title: "SEO", client: "Harbor Law", currency: "USD", state: "signed", token: "TOKEN", tax_bp: 0, lines: [], packages: [], signed_by: "Ana", receipt: { state: "paid", expected_on: null, kind: "card", amount: 180000, last4: null, monthly: 0, next_on: null, invoice: "INVOICE", bill: "BILL" } } as unknown as Facts["quote"];
  const [small, large] = [letter(m, { quote }, BASE)!, letter(m, { quote, large: true }, BASE)!];
  assert.deepEqual([small.attach!.map((a) => a.file), large.attach!.map((a) => a.file)], [["quote", "invoice"], ["invoice"]]);
  assert.match(emailText(m, small), /The signed copy and the paid invoice are attached/);
  assert.match(emailText(m, large), /can be downloaded from the quote\. The paid invoice is attached/);
  assert.equal(large.button!.href, `${BASE}/q/TOKEN`);
});

test("a quote with a payment plan says what comes later, and leads to its invoice", () => {
  const quote = { number: 7, title: "Site", client: "Harbor Law", currency: "USD", state: "signed", token: "TOKEN", tax_bp: 0, lines: [], packages: [], plan: [], signed_by: "Ana", receipt: { state: "paid", expected_on: null, kind: "card", amount: 330000, last4: null, monthly: null, next_on: null, invoice: "INVOICE", bill: null, sale: "SALE", owed: null, plan: [{ part: 1, name: "Deposit", amount: 330000, on: "2026-12-10", state: "paid" }, { part: 2, name: "Design", amount: 330000, on: "2027-01-10", state: "coming" }, { part: 3, name: "Launch", amount: 440000, on: null, state: "coming" }] } } as unknown as Facts["quote"];
  const m = mail("quote_paid", { bill: null, quote: { id: "q", number: 7, title: "Site", token: "TOKEN" } as Mail["quote"] });
  const l = letter(m, { quote }, BASE)!;
  assert.match(emailText(m, l), /Design: \$3,300\.00, January 10, 2027[^]*Launch: \$4,400\.00, on completion of the work/);
  assert.equal(l.button!.href, `${BASE}/p/SALE`);
  assert.equal(letter(mail("team_paid", { bill: null, quote: m.quote }), { quote }, BASE)!.title, "Quote signed, first payment received");
});

test("a bank payment is never called received, or a card", () => {
  const card = { kind: "bank", brand: "First Harbor Bank", last4: "6789" } as NonNullable<Facts["bill"]>["card"];
  const data = { amount: 180000, currency: "USD", invoices: [], card, expected: "2027-01-14" };
  const words = (kind: string, more: object, facts: Facts) => { const m = mail(kind, more); return emailText(m, letter(m, facts, BASE)!); };
  const waiting = words("processing", { data }, { bill: bill({ card }) });
  assert.match(waiting, /Payment processing[^]*Bank account: First Harbor Bank ending in 6789[^]*January 14, 2027/);
  assert.doesNotMatch(waiting, /received|Card/);
  const failed = words("card_failed", { data: { next: "2026-12-17", kind: "bank" } }, { bill: bill({ card, failure: "Bank payment failed: insufficient funds" }) });
  assert.match(failed, /try the same account again on December 17, 2026/);
  assert.doesNotMatch(failed, /card/i);
  const back = words("team_card", { data: { kind: "bank", card: true, next: null } }, { bill: bill({ card, failure: "Bank payment returned: payment not authorized" }) });
  assert.match(back, /returned this payment to the client/);
});

test("a contract's emails go only to whoever has to act, and only while that's true", () => {
  const page = (more = {}) => ({ state: "open", agency: "Bright Search", client: "Harbor Law", name: "Confidentiality", version: 1, expires_on: "2027-01-10", contract: { name: "Confidentiality" }, as: "first", turn: "first", signed_by: null, second: null, ...more }) as unknown as Facts["agreement"];
  const m = (kind: string, data = {}) => mail(kind, { agreement: { id: "a1", name: "Confidentiality", version: 1, token: "T" }, data: { version: 1, ...data } });
  const of = (x: Mail, agreement: Facts["agreement"], more = {}) => letter(x, { agreement, ...more }, BASE);
  assert.equal(of(m("agreement"), page())!.button!.href, `${BASE}/s/T`);
  assert.equal(of(m("agreement"), page({ turn: "second" })), null, "signed already");
  assert.equal(of(m("agreement"), page({ version: 2 })), null, "a newer version went out");
  assert.equal(of(m("agreement_copy"), page()), null);
  const second = page({ as: "second", turn: "second", signed_by: "Ana Ruiz" });
  assert.match(of(m("agreement_reminder", { why: "expiring" }), second)!.subject, /^Signature required by tomorrow/);
  const signed = page({ state: "signed", turn: null, signed_by: "Ana Ruiz", second: { name: "Bo Chen" } });
  assert.deepEqual(of(m("agreement_copy"), signed)!.attach, [{ file: "agreement", name: "signed-contract.pdf" }]);
  assert.deepEqual(of(m("agreement_copy"), signed, { large: true })!.attach, []);
  assert.match(emailText(m("team_agreement"), of(m("team_agreement"), signed)!), /First signature: Ana Ruiz\nSecond signature: Bo Chen/);
  assert.equal(of(m("team_refused", { by: "Bo Chen" }), { state: "declined" })!.button!.href, `${BASE}/contracts/sign/a1`);
});

test("a variable amount says how it was worked out, and asks only while an answer is open", () => {
  const items = [{ name: "Ad management", days: "February 10 to March 9, 2027", note: "10% of $24,000.00 ad spend = $2,400.00, minimum of $1,500.00 already charged", amount: 90_000 }];
  const m = mail("usage_told", { data: { on: "2027-03-10", amount: 90_000, currency: "USD", items } });
  const told = letter(m, { bill: bill({ next_on: "2027-03-10" }) }, BASE)!;
  assert.equal(told.subject, "Upcoming charge from Bright Search: $900.00 on March 10, 2027");
  assert.match(emailText(m, told), /together with your monthly payment[\s\S]*10% of \$24,000\.00 ad spend/);
  assert.match(emailText(m, letter(m, { bill: bill() }, BASE)!), /charged to the saved payment method/);
  const ask = mail("usage_ask", { data: { usage: "u" } });
  const open = { id: "u", name: "Articles", days: "February 10 to March 9, 2027", words: "20 × $150.00 per article = $3,000.00", most: 180_000, amount: 300_000, least: 60_000, total: 240_000, tax_bp: 0, statement: "" };
  assert.match(emailText(ask, letter(ask, { bill: bill({ asks: [open] }) }, BASE)!), /Charge after approval[\s\S]*\$2,400\.00/);
  assert.equal(letter(ask, { bill: bill({ asks: [] }) }, BASE), null, "answered");
  const yes = mail("team_usage", { data: { yes: false, name: "Articles", days: "", amount: 180_000, currency: "USD" } });
  assert.equal(letter(yes, { bill: bill() }, BASE)!.subject, "Harbor Law declined the amount for Articles");
});

test("a yearly payment is announced with its services, and not once it has moved", () => {
  const year = { every: "year", amount: 60_000, on: "2027-01-10" };
  const m = mail("year_ahead", { data: { on: "2027-01-10", amount: 60_000, names: ["Hosting"] } });
  const both = [{ every: "month", amount: 180_000, on: "2027-01-10" }, year];
  const l = letter(m, { bill: bill({ repeats: both }) }, BASE)!;
  assert.equal(l.subject, "Yearly payment to Bright Search: $600.00 on January 10, 2027");
  assert.match(emailText(m, l), /Service: Hosting\nAmount: \$600\.00\nPayment date: January 10, 2027\nTotal on that date: \$2,400\.00/);
  assert.equal(letter(m, { bill: bill({ repeats: [{ ...year, on: "2028-01-10" }] }) }, BASE), null);
  assert.equal(letter(m, { bill: bill({ repeats: both, ending: true }) }, BASE), null);
});

test("a new yearly price is never called monthly", () => {
  const change = { id: "c", service: "Hosting", was: 60_000, price: 72_000, qty: 1, every: "year", items: [{ service: "Hosting", was: 60_000, price: 72_000, qty: 1, every: "year" }], on: "2027-01-10", repeats: [{ every: "year", amount: 72_000, on: "2027-06-10" }], statement: "" };
  const m = mail("price_change", { data: { change: "c" } });
  const text = emailText(m, letter(m, { bill: bill({ change }) }, BASE)!);
  assert.match(text, /New price: \$720\.00 per year\nNew yearly total: \$720\.00 from June 10, 2027/);
  assert.doesNotMatch(text, /month|Effective date/);
});

test("task news and reminders say what happened and lead to the task", () => {
  const update = mail("team_update", { data: { id: "T", name: "WEB-3", title: "Copy", project: "Site", count: 12, lines: [{ by: "sam@agency.test", text: "Commented: Hi" }, { by: null, text: "Changed the labels" }] } });
  const u = letter(update, {}, BASE)!;
  assert.equal(u.subject, "12 updates: WEB-3 Copy");
  assert.match(emailText(update, u), /sam@agency\.test: Commented: Hi[^]*A teammate: Changed the labels[^]*More in the task: 10/);
  assert.equal(u.button!.href, `${BASE}/tasks/T`);
  const task = (id: string, due: string) => ({ id, name: null, title: `Task ${id}`, due, project: null });
  const due = (tasks: object[]) => letter(mail("team_due", { data: { today: "2027-01-10", count: tasks.length, tasks } }), {}, BASE)!;
  assert.deepEqual([due([task("A", "2027-01-10")]).subject, due([task("A", "2027-01-11")]).subject], ["Due today: Task A", "Due January 11, 2027: Task A"]);
  assert.deepEqual([due([task("A", "2027-01-10"), task("B", "2027-01-11")]).subject, due([task("A", "2027-01-10"), task("B", "2027-01-11")]).button!.href], ["2 tasks are due soon", `${BASE}/tasks`]);
  assert.match(letter(mail("team_mention", { data: { id: "T", name: "WEB-3", title: "Copy", project: "Site", by: null, text: "Hi", where: "description" } }), {}, BASE)!.parts.map((p) => ("text" in p ? p.text : "")).join(), /in the description of a task/);
});

test("emails about our own plan say what happens and lead to it", () => {
  for (const [kind, subject, words] of [
    ["plan_soon", "Your Flexmatica trial ends on December 17, 2026", "only pay once the trial is over"],
    ["plan_ended", "Your Flexmatica trial has ended", "Everything you made is still there"],
    ["plan_late", "Your Flexmatica payment didn't go through", "try the card again"],
  ] as const) {
    const l = letter(mail(kind, { data: { ends: "2026-12-17T15:00:00Z" } }), {}, BASE)!;
    assert.equal(l.subject, subject);
    assert.match(emailText(mail(kind), l), new RegExp(words));
    assert.match(emailText(mail(kind), l), /\/settings\/plan/);
    assert.match(emailText(mail(kind), l), /clients' payments continue/);
  }
});

test("a refund says how much, of what, and where it went", () => {
  const data = { amount: 40000, currency: "USD", paid: 100000, back: 60000, method: { kind: "card", brand: "visa", last4: "4242" }, numbers: [1004] };
  const part = letter(mail("refund", { data }), {}, BASE)!;
  assert.equal(part.subject, "Refund from Bright Search: $400.00");
  assert.match(emailText(mail("refund"), part), /part of your payment[^]*Refund: \$400\.00\nInvoice: 1004\nPayment: \$1,000\.00\nRefunded in total: \$600\.00/);
  const whole = emailText(mail("refund"), letter(mail("refund", { data: { ...data, amount: 100000, back: 100000, numbers: [1004, 1005] } }), {}, BASE)!);
  assert.match(whole, /refunded your payment[^]*Invoices: 1004, 1005/);
  assert.doesNotMatch(whole, /in total/);
});

test("the end of a dispute, a reminder, and another Stripe account", () => {
  const end = (more: object) => letter(mail("team_dispute_end", { data: { amount: 180000, currency: "USD", on: "2026-12-10", ...more } }), {}, BASE)!;
  assert.deepEqual([end({ lost: false }).subject, end({ lost: true }).subject], ["Dispute won: Harbor Law", "Dispute lost: Harbor Law"]);
  assert.match(emailText(mail("team_dispute_end"), end({ lost: true, paused: true })), /returned the payment to them\. Their billing is still paused/);
  const late = mail("card_failed", { data: { why: "late", kind: "card" } });
  assert.equal(letter(late, { bill: bill() }, BASE)!.subject, "Reminder: $1,800.00 due to Bright Search");
  assert.equal(letter(late, { bill: bill({ terms: { owed: 0, ready: true, started: false, statement: "" } }) }, BASE), null, "paid meanwhile");
  const moved = mail("card_failed", { data: { why: "account" } });
  assert.match(emailText(moved, letter(moved, { bill: bill({ needs_card: true }) }, BASE)!), /new Stripe account/);
  assert.equal(letter(moved, { bill: bill({ needs_card: false }) }, BASE), null, "added meanwhile");
});

test("a corrected meeting says what changed, and keeps its place in the calendar", () => {
  const now = { ...meeting, moves: 2, place_at: "https://meet.example.test/new" };
  const told = (kind: string, data: Record<string, unknown>, open = now) => letter(mail(kind, { meeting: { ...guest, moves: 2 }, data: { moves: 2, ...data } }), { meeting: open }, BASE)!;
  const l = told("meeting_changed", { place: true, host: false });
  assert.match(subject(l), /^Meeting updated: Intro call/);
  const text = emailText(mail("meeting_changed"), l);
  assert.match(text, /has a new video link\. The time stays the same\./);
  assert.match(text, /meet\.example\.test\/new/);
  const ics = (x: typeof l) => { const a = x.attach![0]!; return a.file === "event" ? a.ics.replaceAll("\r\n ", "") : ""; };
  assert.match(ics(l), /METHOD:REQUEST[\s\S]*UID:tttttttttttttttt@flexmatica[\s\S]*SEQUENCE:2[\s\S]*STATUS:CONFIRMED/);
  assert.match(emailText(mail("meeting_changed"), told("meeting_changed", { place: false, host: true })), /has a new host: sam@agency\.test\. The time stays the same\./);
  assert.match(subject(told("team_changed", { host: true })), /^Meeting assigned to you: Lee Park/);
  const gone = told("team_changed", { host: true, gone: true });
  assert.match(subject(gone), /^Meeting handed over: Lee Park/);
  assert.match(ics(gone), /UID:host-t[\s\S]*STATUS:CANCELLED/);
});

test("signed and not paid: a copy for the signer and a note for the team, and neither once it's paid", () => {
  const q = { id: "q", number: 7, title: "SEO", token: "TOKEN", version: 1 } as Mail["quote"];
  const pay = { due: 180000, repeats: [], pay_by: "2027-01-10", late: false };
  const quote = (more = {}) => ({ number: 7, title: "SEO", client: "Harbor Law", currency: "USD", state: "signed", version: 1, token: "TOKEN", tax_bp: 0, lines: [], packages: [], signed_by: "Ana", pay, ...more }) as unknown as Facts["quote"];
  const m = mail("quote_signed", { quote: q, data: { version: 1 } });
  const l = letter(m, { quote: quote() }, BASE)!;
  assert.deepEqual(l.attach!.map((a) => a.file), ["quote"]);
  assert.match(emailText(m, l), /The signed copy is attached[^]*Complete payment: https:\/\/app\.example\.test\/q\/TOKEN/);
  assert.match(emailText(m, fingerprinted(l, "abc123")), /Fingerprint of the signed copy \(SHA-256\): abc123/);
  const t = mail("team_signed", { quote: q, data: { version: 1 } });
  assert.equal(subject(letter(t, { quote: quote() }, BASE)!), "Quote 7 signed by Harbor Law, payment pending");
  for (const kind of ["quote_signed", "team_signed"]) assert.equal(letter(mail(kind, { quote: q, data: { version: 1 } }), { quote: quote({ pay: null }) }, BASE), null, kind);
});

test("an updated contract says that the last signature no longer counts", () => {
  const agreement = { contract: {}, state: "open", as: "first", turn: "first", version: 2, name: "NDA", client: "Harbor Law", expires_on: "2027-01-10", token: "T", replaced: { name: "Ana Ruiz", at: "2026-12-14T12:00:00Z" } };
  const m = mail("agreement", { agreement: { id: "a", name: "NDA", token: "T" } as Mail["agreement"], data: { version: 2 } });
  const text = (more = {}) => emailText(m, letter(m, { agreement: { ...agreement, ...more } as unknown as Facts["agreement"] }, BASE)!);
  assert.match(text(), /replaces the contract that Ana Ruiz signed on December 14, 2026\. That signature no longer counts/);
  assert.doesNotMatch(text({ replaced: null }), /no longer counts/);
  const second = mail("agreement_reminder", { agreement: m.agreement, data: { version: 2, second: true } });
  const said = (opened: boolean) => emailText(second, letter(second, { agreement: { ...agreement, as: "second", turn: "second", signed_by: "Ana Ruiz", opened } as unknown as Facts["agreement"] }, BASE)!);
  assert.match(said(false), /hasn't been opened from your link yet/);
  assert.doesNotMatch(said(true), /hasn't been opened/);
});

test("an updated quote says what changed, only when someone wrote it, and a withdrawn one never asks for money", () => {
  const page = (more = {}) => ({ state: "open", agency: "Bright Search", client: "Harbor Law", number: 7, version: 2, title: "SEO", intro: "", lines: [], packages: [], plan: [], tax_bp: 0, currency: "USD", expires_on: "2027-01-10", as: "first", turn: "first", changes: "Landing page added", ...more }) as unknown as Facts["quote"];
  const m = (kind: string) => mail(kind, { quote: { id: "q", number: 7, title: "SEO", version: 2, token: "t" }, data: { version: 2 } });
  const text = (q: Facts["quote"]) => emailText(m("quote"), letter(m("quote"), { quote: q }, BASE)!);
  assert.match(text(page()), /Changed since the last version: Landing page added/);
  assert.doesNotMatch(text(page({ changes: null })), /Changed since/);
  for (const kind of ["quote_ready", "quote_unpaid"]) assert.equal(letter(m(kind), { quote: page({ state: "signed", withdrawn: true, pay: null }) }, BASE), null, kind);
});

test("a client reads what the team answered, with the way back to it", () => {
  const m = mail("client_answer", { data: { project_id: "p" } }), answers = [{ task: "Logo", text: "Version 2 is in" }, { task: "Menu", text: "Done today" }];
  const l = letter(m, { answers: { project: "Website", token: "tok", answers } }, BASE)!, text = emailText(m, l);
  assert.equal(l.subject, "2 new answers: Website");
  assert.match(text, /Bright Search answered your comments in Website/);
  for (const w of ["Version 2 is in", "Done today", `${BASE}/c/tok`]) assert.ok(text.includes(w), w);
  assert.ok(emailText(m, letter(m, { answers: { project: "Website", guest: "p1", answers: answers.slice(0, 1) } }, BASE)!).includes(`${BASE}/shared/p1`));
  // Hidden or deleted before it went.
  assert.equal(letter(m, { answers: null }, BASE), null);
});

test("the emails about an account: one that exists, and both halves of a new address", () => {
  const own = (kind: string, data: object) => mail(kind, { workspace: null, to: "old@x.test", made: new Date().toISOString(), data: data as Mail["data"] });
  const has = letter(own("account_exists", { next: "/invite/abc" }), {}, BASE)!;
  assert.deepEqual(has.button, { label: "Sign in", href: `${BASE}/login?next=%2Finvite%2Fabc` });
  const both = letter(own("account_leave", { token: "t1", other: "new@x.test" }), {}, BASE)!;
  assert.match(emailText(own("account_leave", {}), both), /from old@x\.test to new@x\.test/);
  assert.match(both.button!.href, /\/confirm\?token=t1.*&change$/);
  // Its link is erased once it's sent, and then there's nothing left to send.
  assert.equal(letter(own("account_move", { other: "new@x.test" }), {}, BASE), null);
});

test("a teammate's email says what's still true, and nothing once nothing is", () => {
  const m = mail("team_task", { data: { count: 2, tasks: [{ id: "a", name: "WEB-1", title: "Old", due: null, project: null }, { id: "b", name: "WEB-2", title: "New", due: null, project: null }] } });
  assert.equal(letter(m, { still: null }, BASE), null);
  const l = letter(m, { still: { count: 1, tasks: [{ id: "b", name: "WEB-2", title: "New", due: null, project: null }] } }, BASE)!;
  assert.ok(!JSON.stringify(l).includes("Old") && JSON.stringify(l).includes("New"));
});

test("owners hear of submissions held as spam, and of storage that's nearly full", () => {
  const one = letter(mail("team_spam", { data: { count: 1, forms: ["Lead form"] } }), {}, BASE)!;
  assert.deepEqual([one.subject, one.button?.href], ["1 form submission held as spam", `${BASE}/forms/submissions?view=spam`]);
  assert.equal(letter(mail("team_spam", { data: { count: 3, forms: ["A", "B"] } }), {}, BASE)!.subject, "3 form submissions held as spam");
  assert.match(letter(mail("team_storage"), {}, BASE)!.subject, /over 80 percent full/);
});

test("the Monday email counts increases the clients answered", () => {
  const l = letter(mail("team_week", { data: { ending: [], failed: [], pending: 0, numbers: 0, approved: 2, declined: 1 } }), {}, BASE)!;
  assert.equal(l.subject, "Weekly summary: 2 price increases approved, 1 price increase declined");
  assert.equal(letter(mail("team_week", { data: { ending: [], failed: [], pending: 0, numbers: 0, approved: 0, declined: 0 } }), {}, BASE), null);
});
