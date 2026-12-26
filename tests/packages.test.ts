import assert from "node:assert/strict";
import { test } from "node:test";
import { addPack, blocked, box, copyOffers, firstPack, MAX_LINES, newLine, offerOf, packFacts, packOf, toPacks, toSingle, withPack, type Line } from "../src/lib/quotes.ts";
import { newSlide, rowsOf } from "../src/lib/proposal.ts";

const seo = newLine("month", { name: "SEO", price: 100_000 });
const setup = newLine("once", { name: "Setup", price: 50_000 });
const extra = newLine("month", { name: "Reports", price: 20_000, optional: true });
/** Basic 1,000, Standard 2,000, Premium 3,000 a month, each with a setup of its own. */
const three = () => {
  const o = toPacks([seo, setup, extra]);
  return { ...o, lines: o.lines.map((l) => (l.package && l.every === "month" ? { ...l, price: l.price * (o.packages.findIndex((k) => k.id === l.package) + 1) } : l)) };
};
const base = { title: "SEO", tax_bp: 0, expires_on: null };
const why = (q: Parameters<typeof blocked>[0]) => blocked(q, "a@b.co", "2026-12-26", true);

test("one price becomes three packages with its services, and extras stay for all", () => {
  const o = three();
  assert.deepEqual(o.packages.map((k) => [k.name, k.best]), [["Basic", false], ["Standard", true], ["Premium", false]]);
  assert.deepEqual([o.lines.length, new Set(o.lines.map((l) => l.id)).size], [7, 7]);
  assert.equal(firstPack(o.packages), o.packages[1]!.id);
  assert.equal(why({ ...base, ...o }), null);
});
test("only the picked package counts, and until then the recommended one", () => {
  const o = three();
  assert.equal(packOf(o.lines, o.packages)?.name, "Standard");
  assert.equal(box(o.lines, "month", 0).total, 200_000);
  const premium = withPack(o.lines, o.packages[2]!.id);
  assert.deepEqual([box(premium, "month", 0).total, box(premium, "once", 0).total], [300_000, 50_000]);
  assert.deepEqual(offerOf(premium, o.packages[2]!.id).map((l) => [l.name, l.optional, "package" in l]), [["SEO", false, false], ["Setup", false, false], ["Reports", true, false]]);
});
test("a package's price has what's in every package, and no extras", () => {
  const o = three();
  const lines: Line[] = [...o.lines, newLine("once", { name: "Kickoff", price: 10_000, qty: 2 })];
  assert.deepEqual(packFacts(lines, o.packages[0]!.id), { month: 100_000, room: 0, once: 70_000, items: ["SEO", "Setup", "2 × Kickoff"] });
});
test("back to one price keeps one package's services", () => {
  const o = three();
  const one = toSingle(o.lines, o.packages[2]!.id);
  assert.deepEqual([one.packages, one.lines.map((l) => [l.name, l.price, l.optional])], [[], [["SEO", 300_000, false], ["Setup", 50_000, false], ["Reports", 20_000, true]]]);
});
test("a copy has ids of its own and the same offers", () => {
  const o = three();
  const c = copyOffers(o);
  assert.ok(c.packages.every((k) => !o.packages.some((x) => x.id === k.id)) && c.lines.every((l) => !o.lines.some((x) => x.id === l.id)));
  assert.deepEqual(c.packages.map((k) => packFacts(c.lines, k.id)), o.packages.map((k) => packFacts(o.lines, k.id)));
  const d = addPack(o, o.packages[0]!.id);
  assert.deepEqual([d.packages.map((k) => k.name), packFacts(d.lines, d.id)], [["Basic", "Basic copy", "Standard", "Premium"], packFacts(o.lines, o.packages[0]!.id)]);
});
test("too many services for three copies go in the first package", () => {
  const o = toPacks(Array.from({ length: 20 }, () => seo));
  assert.ok(o.lines.length <= MAX_LINES && o.lines.every((l) => l.package === o.packages[0]!.id));
});
test("every package has to be one a client can pay", () => {
  const o = three();
  const [basic, , premium] = o.packages as [typeof o.packages[0], unknown, typeof o.packages[0]];
  assert.equal(why({ ...base, ...o, lines: o.lines.filter((l) => l.package !== premium.id) }), "Service required in Premium");
  assert.equal(why({ ...base, ...o, lines: o.lines.map((l) => (l.package === basic.id ? { ...l, price: 0 } : l)) }), "Price required in Basic");
  assert.equal(why({ ...base, ...o, packages: o.packages.map((k) => ({ ...k, name: "" })) }), "Package name required");
  assert.equal(why({ ...base, ...o, lines: o.lines.map((l) => (l.package === premium.id ? { ...l, price: 60_000_000 } : l)) }), "Total above the card payment limit");
  // Three offers of 400,000 are fine: only one is ever paid.
  assert.equal(why({ ...base, ...o, lines: o.lines.map((l) => (l.package && l.every === "month" ? { ...l, price: 40_000_000 } : l)) }), null);
});
test("a service in several packages is once on the proposal", () => {
  assert.deepEqual(rowsOf(newSlide("services"), three().lines).map((i) => [i.title, i.value]), [["SEO", ""], ["Setup", ""], ["Reports", "Optional"]]);
});
