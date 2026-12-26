import assert from "node:assert/strict";
import { test } from "node:test";
import { nameFromEmail } from "../src/lib/names.ts";
import { buildTimeline } from "../src/lib/timeline.ts";

const client = { id: "c", created_at: "2026-10-15T12:00:00Z", notes: [], deals: [], contacts: [], tasks: [], quotes: [], payments: [], meetings: [] };

test("a new client's history is that it was added", () => {
  const months = buildTimeline(client);
  assert.deepEqual(months.map((m) => [m.label, m.rows.map((r) => r.kind)]), [["October 2026", ["client"]]]);
});

test("history runs newest first, by month, and leaves out open tasks", () => {
  const months = buildTimeline({
    ...client,
    // The database's own time format, beside the browser's.
    notes: [{ id: "n", created_at: "2026-12-10T09:00:00.123456+00:00" }],
    deals: [{ id: "d", name: "SEO", created_at: "2026-10-20T09:00:00+00:00" }],
    contacts: [{ id: "p", name: "Ana", created_at: "2026-12-10T12:00:00+00:00" }],
    tasks: [{ id: "t1", done_at: null }, { id: "t2", done_at: "2026-12-10T10:00:00.000Z" }],
  });
  assert.deepEqual(months.map((m) => m.label), ["December 2026", "October 2026"]);
  assert.deepEqual(months.flatMap((m) => m.rows.map((r) => r.key)), ["pp", "tt2", "nn", "dd", "cc"]);
});

test("a meeting shows when it was booked, and then how it ended", () => {
  const m = { id: "g", title: "Intro call", name: "Ana", start_at: "2026-12-10T15:00:00Z", end_at: "2026-12-10T15:30:00Z", status: "booked" as const, no_show: false, created_at: "2026-12-08T09:00:00Z", cancelled_at: null };
  const seen = (more: Partial<Omit<typeof m, "cancelled_at" | "status">> & { status?: "booked" | "cancelled"; cancelled_at?: string }, now: string) => buildTimeline({ ...client, meetings: [{ ...m, ...more }] }, Date.parse(now)).flatMap((x) => x.rows.map((r) => r.key));
  assert.deepEqual(seen({}, "2026-12-09T00:00:00Z"), ["ggbooked", "cc"]);
  assert.deepEqual(seen({}, "2026-12-11T00:00:00Z"), ["ggheld", "ggbooked", "cc"]);
  assert.deepEqual(seen({ status: "cancelled", cancelled_at: "2026-12-09T09:00:00Z" }, "2026-12-11T00:00:00Z"), ["ggcancelled", "ggbooked", "cc"]);
});

test("a teammate's name comes from their email", () => {
  assert.equal(nameFromEmail("sam.lee@bright.test"), "Sam Lee");
  assert.equal(nameFromEmail("sam@bright.test"), "Sam");
  assert.equal(nameFromEmail("_@bright.test"), "_@bright.test");
});

test("a quote viewed and declined at the same moment reads in order", () => {
  const at = "2026-03-02T10:00:00Z";
  const q = { id: "q", number: 1001, sent_at: "2026-03-01T10:00:00Z", viewed_at: at, signed_at: null, declined_at: at, decline_reason: null };
  const [month] = buildTimeline({ id: "c", created_at: "2026-03-01T09:00:00Z", notes: [], deals: [], contacts: [], tasks: [], quotes: [q], payments: [], meetings: [] });
  assert.deepEqual(month!.rows.map((r) => (r.kind === "quote" ? r.what : r.kind)), ["declined", "viewed", "sent", "client"]);
});

test("a payment in the same second as the signature comes after it", () => {
  const q = { id: "q", number: 1001, sent_at: "2026-03-01T10:00:00Z", viewed_at: null, signed_at: "2026-03-02T10:00:00.640Z", declined_at: null, decline_reason: null };
  const [month] = buildTimeline({ id: "c", created_at: "2026-03-01T09:00:00Z", notes: [], deals: [], contacts: [], tasks: [], quotes: [q], payments: [{ id: "p", amount: 100, currency: "USD", paid_at: "2026-03-02T10:00:00Z", invoices: [] }], meetings: [] });
  assert.deepEqual(month!.rows.map((r) => (r.kind === "quote" ? r.what : r.kind)), ["payment", "signed", "sent", "client"]);
});
