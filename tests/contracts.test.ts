import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { detectFields } from "../src/lib/contracts/fields.ts";
import { readLayout } from "../src/lib/contracts/layout.ts";
import { asksOf, clamp, contractBlocked, contractDoubts, placeFound, shownIn, signsTwice, type Contract, type Placed, type Sent } from "../src/lib/contracts/place.ts";
import { fillWords, unknownWord, wordsOf } from "../src/lib/contracts/words.ts";
import { emptySection, keyTerms, readContract } from "../src/lib/contracts/doc.ts";
import { amountOf, copySlides, filledSlides, firstWords, hasContent, newItem, newSlide, pricesOf, rowsOf, shownSlides } from "../src/lib/proposal.ts";
import { planName, starter } from "../src/lib/starters.ts";
import { newLine } from "../src/lib/quotes.ts";

test("words are filled once, and unknown ones stay to be seen", () => {
  assert.equal(fillWords("{{client}} and {{ monthly }}, {{nope}}", { client: "{{monthly}}", monthly: "$5" }), "{{monthly}} and $5, {{nope}}");
  assert.equal(unknownWord("{{client}} {{ price }}"), "price");
  assert.equal(unknownWord("{{}}"), "");
  assert.equal(unknownWord("{{client}} pays"), null);
  const v = wordsOf({ number: 7, lines: [newLine("month", { name: "SEO", price: 180000 }), newLine("month", { name: "Extra", price: 5, optional: true })], tax_bp: 0, starts: "first", min_months: 0, currency: "USD", client: "C", signatory: "S", agency: "A" }, "2026-12-25");
  assert.deepEqual([v.monthly, v.once, v.start, v.term, v.date], ["$1,800.00", "$0.00", "January 1, 2027", "No minimum", "December 25, 2026"]);
});

/** A contract with two signature blocks side by side, as most are, or a third one under them. */
async function sample(left: string, right: string, below = "") {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([612, 792]).drawText("This agreement is between the parties below.", { x: 72, y: 700, size: 11, font });
  const page = doc.addPage([612, 792]);
  const col = (x: number, who: string, top = 640) => ["Signature: ____________________", "Name: ________________________", "Title: _________________________", "Date: _________________________"].forEach((t, i) => { if (!i) page.drawText(who, { x, y: top, size: 11, font }); page.drawText(t, { x, y: top - 40 - i * 34, size: 11, font }); });
  col(72, left);
  col(330, right);
  if (below) col(72, below, 400);
  return doc.save();
}
const find = async (left: string, right: string, agency = "Bright Search", below = "") => {
  const { pages, sizes } = await readLayout(new Uint8Array(await sample(left, right, below)));
  let n = 0;
  return { sizes, fields: placeFound(detectFields(pages), agency, sizes, () => `f${++n}`) };
};

test("the places to sign are found and given to the right side", async () => {
  for (const [left, right, agencyLeft] of [["AGENCY", "CLIENT", true], ["CLIENT", "SERVICE PROVIDER", false], ["Northwind Dental", "Bright Search", false]] as const) {
    const { fields, sizes } = await find(left, right);
    assert.deepEqual(sizes.map((s) => Math.round(s.width)), [612, 612]);
    for (const who of ["agency", "client"] as const) {
      const own = fields.filter((f) => f.who === who);
      assert.deepEqual(own.map((f) => f.kind).sort(), ["date", "name", "signature", "title"], `${left} / ${right}: ${who}`);
      assert.ok(own.every((f) => f.page === 2 && f.x < 306 === ((who === "agency") === agencyLeft)), `${left} / ${right}: ${who} side`);
    }
  }
});

test("two people at the client each get their own place, and one person in two places is pointed out", async () => {
  const { fields } = await find("AGENCY", "Ana Ruiz, CEO", "Bright Search", "Bo Chen, CFO");
  for (const who of ["agency", "client", "second"]) assert.deepEqual(fields.filter((f) => f.who === who).map((f) => f.kind).sort(), ["date", "name", "signature", "title"], who);
  assert.equal(signsTwice(fields), null);
  const same = fields.map((f) => (f.who === "second" ? { ...f, who: "client" as const } : f));
  assert.equal(signsTwice(same), "client");
  const file = { body: "", file_id: "f", fields: same };
  assert.deepEqual(contractDoubts(file, null, ["Ana"]).map((d) => d.title), ["One person signs in two places"]);
  // A signature on every page, with the name once, is one person's.
  assert.equal(signsTwice([...fields.filter((f) => f.who === "client"), { ...fields.find((f) => f.who === "client" && f.kind === "signature")!, id: "x", page: 1 }]), null);
});

test("what's asked before a contract goes out: letters a PDF can't show, and no signature of the agency's", () => {
  const written = { body: "Words", file_id: null, fields: [] };
  const signer = { name: "Sam", title: "", mark: "data:a" };
  assert.deepEqual(contractDoubts(written, signer, ["王小明", "Ana"]), []);
  assert.deepEqual(contractDoubts(written, null, []).map((d) => [d.ok, d.cancel, d.sign]), [["Send without it", "Add your signature", true]]);
  assert.equal(contractDoubts(written, null, [], false)[0]!.sign, undefined);
  assert.match(contractDoubts({ ...written, body: "สวัสดี" }, signer, [])[0]!.body, /^Thai letters show as empty boxes/);
  assert.match(contractDoubts(undefined, null, ["สวัสดี"])[0]!.body, /^Thai/);
});

test("each field shows its own person's words, and a field stays on its page", () => {
  const f = (x: Partial<Placed>): Placed => ({ id: "a", page: 1, x: 0, y: 0, w: 100, h: 20, kind: "name", who: "client", required: true, label: "", ...x });
  const c: Pick<Sent, "signer" | "values" | "filled"> = { signer: { name: "Sam", title: "Owner", mark: "data:a", on: "2026-12-01" }, values: { client: "Northwind", agency: "Bright", monthly: "$5", date: "December 25, 2026" }, filled: { t: "CEO" } };
  const me = { name: " Ana ", mark: null, initials: null };
  const see = (x: Partial<Placed>, who = me, signed = false) => shownIn(f(x), c, who, signed);
  assert.deepEqual([see({}), see({ who: "agency" }), see({ kind: "company" }), see({ kind: "company", who: "agency" }), see({ kind: "monthly", who: "quote" }), see({ id: "t", kind: "title" })], ["Ana", "Sam", "Northwind", "Bright", "$5", "CEO"]);
  assert.deepEqual([see({ kind: "date" }), see({ kind: "date" }, me, true), see({ kind: "date", who: "agency" })], ["", "December 25, 2026", "December 1, 2026"]);
  assert.deepEqual(clamp({ x: 600, y: -5, w: 100, h: 20 }, { width: 612, height: 792 }), { x: 512, y: 0, w: 100, h: 20 });
});

test("a contract that isn't ready says why", () => {
  const k: Contract = { id: "k", name: "K", body: "", file_id: null, pages: [], fields: [], is_default: false };
  const sig: Placed = { id: "s", page: 1, x: 0, y: 0, w: 9, h: 9, kind: "signature", who: "client", required: true, label: "" };
  assert.equal(contractBlocked(undefined, null), null);
  assert.match(contractBlocked(k, null)!, /text required/);
  assert.match(contractBlocked({ ...k, body: "{{x}}" }, null)!, /Unknown field.*x/);
  assert.match(contractBlocked({ ...k, body: "## Fees\n\n## Term\nOne year" }, null)!, /Text required in section “1. Fees”/);
  assert.equal(contractBlocked({ ...k, body: "{{client}}" }, null), null);
  assert.match(contractBlocked({ ...k, file_id: "f" }, null)!, /Client signature/);
  assert.match(contractBlocked({ ...k, file_id: "f", fields: [sig, { ...sig, id: "a", who: "agency" }] }, null)!, /Agency signature/);
  assert.equal(contractBlocked({ ...k, file_id: "f", fields: [sig] }, null), null);
});

test("slides nobody filled in never reach the client", () => {
  const lines = [newLine("month", { name: "SEO", description: "Work" }), newLine("once", { name: " " }), newLine("once", { name: "Audit", optional: true })];
  const slides = starter("We help dentists. ".repeat(40));
  const seen = shownSlides(slides, lines).map((s) => s.layout);
  assert.deepEqual(seen, ["cover", "text", "cards", "services", "steps", "timeline", "text", "pricing", "steps"]);
  assert.ok(!shownSlides(slides, []).some((s) => s.layout === "services" || s.layout === "pricing"));
  assert.deepEqual(rowsOf(newSlide("services"), lines).map((i) => [i.title, i.value]), [["SEO", ""], ["Audit", "Optional"]]);
  assert.equal(hasContent(newSlide("numbers", { items: [newItem({ value: "3x" })] }), []), true);
  const copy = copySlides(slides);
  assert.ok(copy.every((s, i) => s.id !== slides[i]!.id && s.heading === slides[i]!.heading));
  assert.ok(firstWords("We help dentists. ".repeat(40)).length <= 400);
  assert.equal(firstWords("Short."), "Short.");
});

test("a written contract is read into sections, and no word is lost", () => {
  const show = (t: string) => readContract(t).map((b) => `${b.kind}:${b.spans.map((s) => (s.bold ? `<${s.text}>` : s.text)).join("")}`);
  assert.deepEqual(show("## Services\nWork for **Ana**.\nMore.\n\n- One\n* Two\n## Fees\n$5"), ["heading:1. Services", "para:Work for <Ana>.\nMore.", "item:One", "item:Two", "heading:2. Fees", "para:$5"]);
  // Pasted text keeps its own numbers, a numbered list stays a list, and a sentence is never a title.
  assert.deepEqual(show("1. Scope\nWork.\r\n\r\n2. Fees\nMoney."), ["heading:1. Scope", "para:Work.", "heading:2. Fees", "para:Money."]);
  assert.deepEqual(show("1. One\n2. Two\n3. Three"), ["para:1. One\n2. Two\n3. Three"]);
  assert.deepEqual(show("12 months is the term.\nThen it ends."), ["para:12 months is the term.\nThen it ends."]);
  assert.deepEqual(show("a ** b ** c"), ["para:a ** b ** c"]);
  assert.deepEqual(show("## Only"), ["heading:Only"]);
  assert.deepEqual([emptySection("## A\nx\n## B"), emptySection("## A\n- x"), emptySection("")], ["2. B", null, null]);
  assert.deepEqual(keyTerms({ number: "7", monthly: "$0.00", once: "$500.00", start: "May 1", term: "3 months" }).map((t) => t.key), ["number", "once"]);
  assert.deepEqual(keyTerms({ monthly: "€1.800,00", once: "0,00 €", start: "May 1", term: "3 months" }).map((t) => t.key), ["monthly", "start", "term"]);
  const once = "$500.00";
  assert.deepEqual([keyTerms({ once, schedule: "$500.00 at signing" }).length, keyTerms({ once, schedule: "$250.00 at signing and $250.00 when the work is complete" }).length], [1, 2]);
});

test("prices, charts and names on slides", () => {
  const lines = [newLine("month", { name: "Extra", price: 100, optional: true }), newLine("month", { name: "SEO", price: 1000, qty: 2 }), newLine("once", { name: " ", price: 900 })];
  const [month, ...rest] = pricesOf(lines, 1000);
  assert.deepEqual([month!.lines.map((l) => l.name), month!.total, rest.length], [["SEO", "Extra"], 2200, 0]);
  assert.deepEqual(["+1,250 leads", "3.1x", "12 500", "-4%", "none"].map(amountOf), [1250, 3.1, 12500, -4, null]);
  assert.equal(filledSlides([newSlide("text", { text: "{{agency}} for {{client}}, {{monthly}}" })], { client: "C", agency: "A" })[0]!.text, "A for C, {{monthly}}");
  assert.equal(planName("web"), "Website proposal");
  for (const focus of ["seo", "ads", "social", "content", "web", "full", "other"] as const) assert.ok(shownSlides(starter("", focus), []).length >= 6, focus);
});

test("a second signer sees and fills only their own places", () => {
  const f = (x: Partial<Placed>): Placed => ({ id: "s", page: 1, x: 0, y: 0, w: 1, h: 1, kind: "signature", who: "client", required: true, label: "", ...x });
  const fields = [f({}), f({ id: "t", kind: "title" }), f({ id: "t2", kind: "title", who: "second", page: 2 }), f({ id: "o2", kind: "text", who: "second" })];
  assert.deepEqual([asksOf(fields, "client").map((x) => x.id), asksOf(fields, "second").map((x) => x.id)], [["t"], ["o2", "t2"]]);
  const c = { values: {}, filled: { t2: "CFO" } };
  const first = { name: "Ana", mark: "A", initials: "a" };
  const second = { name: "Bo", mark: "B", initials: "b", on: "2026-12-26" };
  assert.deepEqual([f({ who: "second" }), f({ who: "second", kind: "name" }), f({ who: "second", kind: "title", id: "t2" })].map((x) => shownIn(x, c, first, true, second)), ["B", "Bo", "CFO"]);
  assert.equal(shownIn(f({ who: "second" }), c, first, false, null), "");
});

test("what stops a contract with two signers, or without a quote", () => {
  const sig: Placed = { id: "s", page: 1, x: 0, y: 0, w: 1, h: 1, kind: "signature", who: "client", required: true, label: "" };
  const k = { body: "", file_id: "f", fields: [sig] };
  assert.match(contractBlocked(k, null, { two: true })!, /Second/);
  assert.equal(contractBlocked({ ...k, fields: [sig, { ...sig, id: "b", who: "second" }] }, null, { two: true }), null);
  assert.match(contractBlocked({ ...k, fields: [sig, { ...sig, id: "b", who: "second" }] }, null)!, /Second/);
  assert.equal(contractBlocked({ body: "{{client}} on {{date}}", file_id: null, fields: [] }, null, { alone: true }), null);
  assert.ok(contractBlocked({ body: "Costs {{monthly}}", file_id: null, fields: [] }, null, { alone: true }));
  assert.ok(contractBlocked({ ...k, fields: [sig, { ...sig, id: "m", who: "quote", kind: "monthly" }] }, null, { alone: true }));
});
