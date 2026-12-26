// Packages on the real database and the stand-in for Stripe: the client pays for the one they picked, and nothing they
// send can make another one of it. Run with npm run test:pay, with the app and npm run stripe running.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { ana, api, BOTH, card, check, client, connect, get, line, nextMonth, open, pay, rpc, signed, ws } from "./kit.mjs";

const packages = [["b", "Basic", false], ["s", "Standard", true], ["p", "Premium", false]].map(([id, name, best]) => ({ id, name, text: "", best }));
const own = (pack, price, more = {}) => line({ id: `${pack}1`, price, package: pack, optional: true, ...more });
const lines = [own("b", 100000), own("s", 200000), own("p", 300000), own("p", 40000, { id: "p2", name: "Workshop", every: "once" }), line({ id: "k", name: "Kickoff", price: 10000, every: "once" }), line({ id: "x", name: "Reports", price: 5000, optional: true })];
const draft = async (c, more = {}) => api(ana, "POST", "quotes?select=id,token,lines", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines, packages, ...more });
const sent = async (c, more) => { const q = (await draft(c, more)).data[0]; const r = await rpc(ana, "quote_send", { p_id: q.id }); assert.ok(r.ok, JSON.stringify(r.data)); return q; };
const says = async (promise, words) => { const r = await promise; assert.equal(r.ok, false, `expected ${words}`); assert.match(r.data.message, words); };
const sign = (q, p_picked) => rpc(null, "quote_sign", { p_token: q.token, p_version: 1, p_name: "Ana Ruiz", p_picked });

before(() => connect());

test("the database refuses packages that don't fit", async () => {
  const c = await client();
  for (const bad of [{ packages: packages.slice(0, 1) }, { packages: [] }, { packages: packages.map((k) => ({ ...k, best: true })) }, { packages: [...packages.slice(0, 2), packages[0]] }, { packages: [{ id: "b" }, ...packages.slice(1)] }, { lines: [own("zz", 100)] }, { lines: [own("b", 100, { optional: false })] }, { lines: [{ ...own("b", 100), package: null }] }])
    assert.equal((await draft(c, bad)).ok, false, JSON.stringify(bad));
  const why = async (more, words) => says(rpc(ana, "quote_send", { p_id: (await draft(c, more)).data[0].id }), words);
  await why({ lines: lines.filter((l) => l.package !== "p") }, /^Service required in Premium$/);
  await why({ lines: lines.filter((l) => l.id !== "k").map((l) => (l.package === "b" ? { ...l, price: 0 } : l)) }, /^Price required in Basic$/);
  await why({ packages: packages.map((k) => ({ ...k, name: " " })) }, /^Package name required$/);
  await why({ lines: lines.map((l) => (l.id === "p1" ? { ...l, price: 99999999 } : l)) }, /above the card payment limit/);
});

test("the recommended package counts until the client picks, whatever the page sent", async () => {
  const c = await client();
  const q = await sent(c, { lines: lines.map((l) => (l.package ? { ...l, picked: true } : l)) });
  const o = await open(q);
  assert.deepEqual([o.packages.map((k) => k.name), o.lines.filter((l) => l.picked).map((l) => l.id)], [["Basic", "Standard", "Premium"], ["s1"]]);
  assert.deepEqual(await get(`deals?company_id=eq.${c.id}&select=monthly,amount`), [{ monthly: 2000, amount: 100 }]);
});

test("they pick one, sign it and pay for that one", async () => {
  const c = await client();
  const q = await signed(c, { lines, packages, tax_bp: 1000 }, ["p", "x"]);
  assert.deepEqual([q.terms.due, q.terms.month], [390500, 335500]);
  const { data } = await pay(q);
  await card(data.url, "4242424242424242");
  assert.equal(await check(q), "paid");
  const o = await open(q);
  assert.deepEqual(o.lines.filter((l) => l.picked || !l.optional).map((l) => l.id), ["p1", "p2", "k", "x"]);
  assert.deepEqual(await get(`billing?company_id=eq.${c.id}&select=monthly,next_on`), [{ monthly: 335500, next_on: nextMonth() }]);
  const [i] = await get(`invoices?company_id=eq.${c.id}&select=amount,lines`);
  assert.deepEqual([i.amount, i.lines.map((l) => l.id).sort()], [390500, ["k", "p1", "p2", "x"]]);
  assert.deepEqual(await get(`deals?company_id=eq.${c.id}&select=monthly,amount,stage`), [{ monthly: 3355, amount: 550, stage: "won" }]);
  const [part] = await get(`billing_parts?company_id=eq.${c.id}&select=lines`);
  assert.deepEqual(part.lines.map((l) => l.id), ["p1", "x"]);
});

test("exactly one package, and no picking inside it", async () => {
  const q = await sent(await client());
  await says(sign(q, []), /^Package required$/);
  await says(sign(q, ["b", "p"]), /^Package required$/);
  await says(sign(q, ["b", "p1"]), /has changed/);
  await says(sign(q, ["s", "nope"]), /has changed/);
  await says(rpc(null, "pay_preview", { p_token: q.token, p_picked: ["x"] }), /^Package required$/);
  assert.equal((await rpc(null, "pay_preview", { p_token: q.token, p_picked: ["b"] })).data.month, 100000);
  // A quote without packages takes no package.
  await says(sign(await sent(await client(), { lines: BOTH, packages: [] }), ["b"]), /has changed/);
});

test("the second person signs the package the first one picked, and an edit starts over", async () => {
  const c = await client();
  const two = (await rpc(ana, "record_new", { p_ws: ws, p_type: "person", p_values: { name: "Bo Chen", email: `bo-${c.id}@example.test`, company_id: c.id } })).data.id;
  const q = await sent(c, { second_id: two });
  assert.ok((await sign(q, ["b"])).ok);
  const [{ token2 }] = await get(`quotes?id=eq.${q.id}&select=token2`);
  assert.deepEqual((await open({ token: token2 })).lines.filter((l) => l.package && l.picked).map((l) => l.package), ["b"]);
  assert.ok((await rpc(ana, "quote_reopen", { p_id: q.id })).ok);
  assert.ok((await rpc(ana, "quote_send", { p_id: q.id })).ok);
  assert.deepEqual((await open(q)).lines.filter((l) => l.package && l.picked).map((l) => l.package), ["s"]);
});
