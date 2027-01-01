// The five reports, next to what Home says, and next to a history written by hand.
import assert from "node:assert/strict";
import { test } from "node:test";
import { admin, ana, api, ben, client, connect, get, job, line, MONTH, paid, rpc, sign, today, ws } from "./kit.mjs";

const report = async (name, more = {}) => { const r = await rpc(ana, `report_${name}`, { p_ws: ws, ...more }); assert.ok(r.ok, JSON.stringify(r.data)); return r.data; };
const home = async () => (await rpc(ana, "home", { p_ws: ws })).data;
const sum = (list, get_) => list.reduce((n, x) => n + get_(x), 0);
const T = today();
/** The first day of the month `n` months from this one. */
const month = (n) => { const [y, m] = T.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10); };
const plus = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const does = async (fn, body) => { const r = await rpc(ana, fn, body); assert.ok(r.ok, `${fn}: ${JSON.stringify(r.data)}`); return r.data; };
/** The same numbers on Home and in the reports, whatever happened before. */
async function same() {
  const [h, revenue, forecast, unpaid, clients] = await Promise.all([home(), report("revenue"), report("forecast"), report("unpaid"), report("clients")]);
  const now = revenue.months.at(-1);
  assert.deepEqual([now.total, now.clients], [h.monthly.amount, h.monthly.clients], "monthly revenue");
  const [first] = forecast.months;
  assert.equal(first.term + first.open + first.once, h.expected.amount, "expected this month");
  assert.deepEqual([sum(unpaid.rows, (r) => r.amount), new Set(unpaid.rows.map((r) => r.company)).size], [h.unpaid.amount, h.unpaid.clients], "unpaid");
  // Everything in this test was paid this month.
  assert.equal(sum(clients.rows, (r) => r.paid), h.paid, "paid");
  assert.equal(sum(clients.rows, (r) => r.monthly), h.monthly.amount, "monthly by client");
  assert.equal(sum(forecast.months, (m) => m.term + m.open + m.once), sum(forecast.rows, (r) => r.total), "the chart and the list");
  assert.equal(revenue.months.reduce((n, m) => n + m.new + m.raised - m.lowered - m.lost, 0), now.total, "what changed adds up to what there is");
  return { h, revenue, forecast, unpaid, clients };
}
const history = async (c, days) => {
  assert.ok((await api(admin, "DELETE", `revenue_days?company_id=eq.${c.id}`)).ok);
  const r = await api(admin, "POST", "revenue_days", days.map(([day, monthly, status = "active"]) => ({ company_id: c.id, workspace_id: ws, day, monthly, status, currency: "USD" })));
  assert.ok(r.ok, JSON.stringify(r.data));
};

test("only the agency's own team", async () => {
  for (const name of ["revenue", "quotes", "forecast", "unpaid", "clients"]) {
    assert.match((await rpc(ben, `report_${name}`, { p_ws: ws })).data.message, /Workspace not found/);
    assert.equal((await rpc(null, `report_${name}`, { p_ws: ws })).ok, false);
  }
  assert.equal((await rpc(ana, "report_ws", { p_ws: ws })).ok, false);
});

test("nothing yet is a report with nothing", async () => {
  const r = await same();
  assert.equal(r.revenue.months.length, 12);
  assert.equal(r.forecast.months.length, 12);
  assert.deepEqual([r.revenue.rows, r.forecast.rows, r.unpaid.rows, r.clients.rows, (await report("quotes")).rows], [[], [], [], [], []]);
});

let steady, term, mixed;
test("the reports and Home say the same", async () => {
  await connect();
  steady = await client();
  await paid(steady, { lines: MONTH });
  await same();
  term = await client();
  await paid(term, { lines: [line({ price: 100000 })], min_months: 6, tax_bp: 1000 });
  mixed = await client();
  await paid(mixed, { lines: [line({ price: 90000 }), line({ id: "q", name: "Report", price: 30000, every: "quarter" }), line({ id: "y", name: "Hosting", price: 120000, every: "year" }), line({ id: "o", name: "Setup", price: 50000, every: "once" })] });
  const { revenue, forecast } = await same();
  assert.equal(revenue.months.at(-1).total, 180000 + 100000 + 90000 + 10000 + 10000, "revenue leaves tax out");
  assert.deepEqual(revenue.rows.map((r) => [r.kind, r.was]), [["new", 0], ["new", 0], ["new", 0]]);
  const of = (c) => forecast.rows.find((r) => r.company === c.id);
  // The first payment is made, so 11 more fit in this month and the 11 after it, or 12 when a month-end day falls differently.
  assert.deepEqual([of(steady).total, of(steady).term, of(steady).open], [11 * 180000, 0, 11 * 180000]);
  assert.deepEqual([of(term).term, of(term).open], [5 * 110000, 6 * 110000], "five more inside the minimum of six");
  assert.equal(of(term).until, (await get(`billing?company_id=eq.${term.id}&select=min_until`))[0].min_until);
  assert.equal(of(mixed).total, 11 * 90000 + 3 * 30000, "a quarterly service three more times, and the next year is just outside");
});

test("a pause lowers, going on raises, an end is a loss", async () => {
  await does("billing_pause", { p_company: steady.id });
  let r = await same();
  assert.equal(r.forecast.rows.some((x) => x.company === steady.id), false, "a paused client isn't in the forecast");
  await history(steady, [[plus(month(-3), 4), 150000], [plus(month(-2), 9), 180000], [plus(month(-1), 2), 0, "paused"], [T, 180000]]);
  await does("billing_resume", { p_company: steady.id });
  await does("billing_end", { p_company: term.id, p_now: true });
  await history(term, [[plus(month(-2), 1), 110000], [T, 0, "ended"]]);
  await history(mixed, [[plus(month(-4), 1), 50000], [plus(month(-3), 1), 0, "ended"], [plus(month(-1), 5), 120000], [plus(month(-1), 6), 110000]]);
  r = await same();
  const kinds = (c) => r.revenue.rows.filter((x) => x.company === c.id).map((x) => [x.month, x.kind, x.now - x.was]).reverse();
  assert.deepEqual(kinds(steady), [[month(-3), "new", 150000], [month(-2), "raised", 30000], [month(-1), "lowered", -180000], [month(0), "raised", 180000]]);
  assert.deepEqual(kinds(term), [[month(-2), "new", 110000], [month(0), "lost", -110000]]);
  assert.deepEqual(kinds(mixed), [[month(-4), "new", 50000], [month(-3), "lost", -50000], [month(-1), "new", 110000]], "someone who left and came back is new, and a day in between doesn't count");
  assert.deepEqual(r.revenue.months.slice(-5).map((m) => m.total), [50000, 150000, 290000, 220000, 290000]);
  // A shorter range starts from what there was before it.
  const short = await report("revenue", { p_months: 2 });
  assert.deepEqual(short.months.map((m) => [m.total, m.new, m.raised, m.lowered, m.lost]), [[220000, 110000, 0, 180000, 0], [290000, 0, 180000, 0, 110000]]);
  assert.equal((await report("revenue", { p_months: 9999 })).months.length, 60);
});

test("a last payment, a payment plan and an invoice that comes back", async () => {
  await does("billing_end", { p_company: steady.id, p_now: false });
  const c = await client();
  const sale = async (more) => { const s = (await api(ana, "POST", "sales?select=id", { workspace_id: ws, company_id: c.id, contact_id: c.who, ...more })).data[0]; await does("sale_send", { p_id: s.id }); return s; };
  await sale({ lines: [line({ name: "Website", price: 600000, every: "once" })], plan: [{ id: "p1", name: "Start", when: "start", percent: 50 }, { id: "p2", name: "Midway", when: "date", on: plus(month(2), 3), percent: 30 }, { id: "p3", name: "End", when: "done" }] });
  const { forecast, unpaid, clients } = await same();
  const last = forecast.rows.find((r) => r.company === steady.id);
  assert.deepEqual([last.total, last.term, last.open], [180000, 180000, 0], "only the last payment is left");
  const row = forecast.rows.find((r) => r.company === c.id);
  assert.deepEqual([row.once, row.done, row.total, row.next], [180000, 120000, 180000, plus(month(2), 3)]);
  assert.equal(forecast.months[2].once, 180000);
  assert.deepEqual(unpaid.rows.map((r) => [r.company, r.amount, r.late, r.failed]), [[c.id, 300000, 0, false]]);
  assert.equal(clients.rows.find((r) => r.company === steady.id).final, true);
  assert.equal(clients.rows.some((r) => r.company === c.id), false, "nothing paid and no agreement yet");
  await api(admin, "PATCH", `invoices?company_id=eq.${c.id}`, { due_on: plus(T, -45) });
  assert.equal((await same()).unpaid.rows[0].late, 45);
});

test("clients: what they paid, for how long, and until when", async () => {
  await api(admin, "PATCH", `billing?company_id=eq.${mixed.id}`, { started_on: plus(month(-14), 0) });
  const { rows } = await report("clients");
  const m = rows.find((r) => r.company === mixed.id);
  assert.deepEqual([m.since, m.months, m.status], [month(-14), 14, "active"]);
  const t = rows.find((r) => r.company === term.id);
  assert.deepEqual([t.status, t.monthly, t.until, t.paid], ["ended", 0, null, 110000]);
  const [y] = (await api(admin, "GET", `payments?company_id=eq.${term.id}&select=id`)).data;
  await api(admin, "PATCH", `payments?id=eq.${y.id}`, { refunded: 10000 });
  assert.equal((await same()).clients.rows.find((r) => r.company === term.id).paid, 100000, "after refunds");
});

test("quotes: how they ended, how fast, by whom and for what", async () => {
  const before = (await report("quotes")).rows;
  assert.equal(before.length, 3);
  assert.ok(before.every((r) => r.state === "signed" && r.days === 0 && r.by === ana.email));
  assert.deepEqual(before.find((r) => r.company === mixed.id).services.sort(), ["Hosting", "Report", "SEO retainer", "Setup"]);
  const make = async (more = {}) => { const c = await client(); const q = (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "Work", lines: MONTH, ...more })).data[0]; await does("quote_send", { p_id: q.id }); return q; };
  // Sent five days before it was signed. A signed quote can't be changed, so its date comes first.
  const late = await make({ lines: [line({ name: "Ads" }), line({ id: "b", name: "Extra", optional: true })] });
  assert.ok((await api(admin, "PATCH", `quotes?id=eq.${late.id}`, { sent_at: new Date(Date.now() - 5 * 86_400_000).toISOString() })).ok);
  await sign(late);
  const no = await make();
  await rpc(null, "quote_decline", { p_token: no.token, p_version: 1, p_reason: "No" });
  const old = await make();
  await api(admin, "PATCH", `quotes?id=eq.${old.id}`, { expires_on: plus(T, -1) });
  const open = await make();
  const moved = await make();
  await api(admin, "PATCH", `quotes?id=eq.${moved.id}`, { starts: "day", start_on: T });
  const gone = await make();
  await api(admin, "PATCH", `quotes?id=eq.${gone.id}`, { sent_at: "2020-01-01T00:00:00Z" });
  const { rows } = await report("quotes");
  const state = (q) => rows.find((r) => r.id === q.id)?.state;
  assert.deepEqual([state(late), state(no), state(old), state(open), state(moved), state(gone)], ["signed", "declined", "expired", "pending", undefined, undefined]);
  const l = rows.find((r) => r.id === late.id);
  assert.deepEqual([l.days, l.services, l.monthly, l.once], [5, ["Ads"], 180000, 0], "what wasn't picked wasn't sold");
});

test("a client who was paused and then left is lost in the month the payments stopped", async () => {
  const c = await client();
  await paid(c, { lines: [line({ price: 200000 })] });
  await does("billing_pause", { p_company: c.id });
  await history(c, [[plus(month(-4), 1), 200000], [plus(month(-2), 1), 0, "paused"]]);
  const mine = async () => (await same()).revenue.rows.filter((x) => x.company === c.id).map((x) => [x.month, x.kind, x.now - x.was, x.paused]).reverse();
  assert.deepEqual(await mine(), [[month(-4), "new", 200000, false], [month(-2), "lowered", -200000, false]], "still paused");
  await history(c, [[plus(month(-4), 1), 200000], [plus(month(-2), 1), 0, "paused"], [plus(month(-1), 1), 0, "ended"]]);
  assert.deepEqual(await mine(), [[month(-4), "new", 200000, false], [month(-2), "lost", -200000, true]]);
});

test("a client whose last month is paid counts until that month is over", async () => {
  const c = await client();
  await paid(c, { lines: [line({ price: 300000 })], tax_bp: 2000 });
  const before = (await same()).h.monthly.amount;
  await does("billing_end", { p_company: c.id, p_now: false });
  const [{ next_on }] = await get(`billing?company_id=eq.${c.id}&select=next_on`);
  assert.ok((await job(`${next_on}T15:00:00Z`)).ok);
  const [b] = await get(`billing?company_id=eq.${c.id}&select=status,net,paid_to`);
  const [last] = await get(`invoices?company_id=eq.${c.id}&select=period_to&order=number.desc&limit=1`);
  assert.deepEqual([b.status, b.net, b.paid_to], ["ended", 300000, last.period_to]);
  assert.deepEqual((await get(`revenue_days?company_id=eq.${c.id}&select=day,status,net&order=day.desc&limit=2`)).map((d) => [d.day, d.status, d.net]), [[plus(last.period_to, 1), "ended", 0], [T, "active", 300000]]);
  // Another client's last payment was on the same run, and counts in the same way.
  const now = await same();
  assert.equal(now.h.monthly.amount, before);
  const row = now.clients.rows.find((r) => r.company === c.id);
  assert.deepEqual([row.monthly, row.until], [300000, last.period_to]);
  // Ended on the spot is a loss on the spot.
  const d = await client();
  await paid(d, { lines: [line({ price: 70000 })] });
  await does("billing_end", { p_company: d.id, p_now: true });
  assert.equal((await same()).h.monthly.amount, before);
});
