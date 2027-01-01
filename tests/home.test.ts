import assert from "node:assert/strict";
import { test } from "node:test";
import { needWords, placeOf, type Need } from "../src/lib/home.ts";

const say = (n: Partial<Need>) => needWords({ company: "c", name: "Northwind", kind: "lead", ...n } as Need, (d) => `<${d}>`);

test("a failed card says what happens next", () => {
  assert.equal(say({ kind: "failed", note: "Card declined: insufficient funds", day: "2027-03-13" }), "Card declined: insufficient funds. Next attempt: <2027-03-13>");
  assert.equal(say({ kind: "failed", note: "Card declined: expired card", day: null, card: true }), "Card declined: expired card. New payment method required");
  assert.equal(say({ kind: "failed", note: null, day: null }), "Payment declined by the bank. No further attempts");
});

test("every other row reads as one plain line", () => {
  assert.equal(say({ kind: "held", count: 1 }), "1 invoice on hold");
  assert.equal(say({ kind: "held", count: 3 }), "3 invoices on hold");
  assert.equal(say({ kind: "unpaid", number: 1004, day: "x", late: true }), "Quote 1004, signed <x>. Payment period ended");
  assert.equal(say({ kind: "declined", number: 1004, day: "x", note: "Too expensive" }), "Quote 1004, “Too expensive”");
  assert.equal(say({ kind: "declined", number: 1004, day: "x", note: null }), "Quote 1004, declined <x>");
  assert.equal(say({ kind: "waiting", number: 1004, day: "x", viewed: false }), "Quote 1004, sent <x>, not viewed");
  assert.equal(say({ kind: "waiting", number: 1004, day: "x", viewed: true }), "Quote 1004, viewed <x>");
});

test("billing that needs the owner", () => {
  assert.equal(say({ kind: "trouble", count: 1 }), "An invoice or charge could not be completed. It is tried again every hour");
  assert.equal(say({ kind: "cards", count: 1 }), "A new payment method is required before the next payment");
  assert.equal(say({ kind: "cards", count: 4 }), "New payment methods are required before the next payment");
  assert.equal(say({ kind: "paused" }), "Billing paused since the dispute");
});

test("an email that reached nobody says which one, and a teammate's address leads to the team", () => {
  assert.equal(say({ kind: "undelivered", number: 1004, note: "a@b.test" }), "Quote 1004, a@b.test");
  assert.equal(say({ kind: "undelivered", title: "Invoice 1042", note: "a@b.test", spam: true }), "Invoice 1042, a@b.test. Marked as spam");
  assert.equal(say({ kind: "mate", note: "a@b.test" }), "This address refuses our emails, so alerts don't arrive");
  const at = (n: Partial<Need>) => placeOf({ company: "c", name: "Northwind", kind: "lead", ...n } as Need);
  assert.deepEqual([at({ kind: "mate" }), at({ kind: "undelivered" }), at({ kind: "undelivered", sale: "s" }), at({ kind: "failed" })], ["/settings/team", "/clients/c", "/invoices/s", "/clients/c/billing"]);
});

test("a declined increase says why", () => {
  assert.equal(say({ kind: "price_no", note: "Too much", day: "x" }), "Price increase “Too much”");
  assert.equal(say({ kind: "price_no", note: null, day: "x" }), "Price increase declined <x>");
});
