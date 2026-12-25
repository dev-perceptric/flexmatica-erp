import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { detectFields } from "../src/lib/contracts/fields.ts";
import { readLayout } from "../src/lib/contracts/layout.ts";
import { clamp, contractBlocked, placeFound, shownIn, type Contract, type Placed, type Sent } from "../src/lib/contracts/place.ts";
import { fillWords, unknownWord, wordsOf } from "../src/lib/contracts/words.ts";
import { copySlides, firstWords, hasContent, newItem, newSlide, rowsOf, shownSlides, starter } from "../src/lib/proposal.ts";
import { newLine } from "../src/lib/quotes.ts";

test("words are filled once, and unknown ones stay to be seen", () => {
  assert.equal(fillWords("{{client}} and {{ monthly }}, {{nope}}", { client: "{{monthly}}", monthly: "$5" }), "{{monthly}} and $5, {{nope}}");
  assert.equal(unknownWord("{{client}} {{ price }}"), "price");
  assert.equal(unknownWord("{{}}"), "");
  assert.equal(unknownWord("{{client}} pays"), null);
  const v = wordsOf({ number: 7, lines: [newLine("month", { name: "SEO", price: 180000 }), newLine("month", { name: "Extra", price: 5, optional: true })], tax_bp: 0, starts: "first", min_months: 0, currency: "USD", client: "C", signatory: "S", agency: "A" }, "2026-12-25");
  assert.deepEqual([v.monthly, v.once, v.start, v.term, v.date], ["$1,800.00", "$0.00", "January 1, 2027", "No minimum", "December 25, 2026"]);
});

/** A contract with two signature blocks side by side, as most are. */
async function sample(left: string, right: string) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([612, 792]).drawText("This agreement is between the parties below.", { x: 72, y: 700, size: 11, font });
  const page = doc.addPage([612, 792]);
  const col = (x: number, who: string) => ["Signature: ____________________", "Name: ________________________", "Title: _________________________", "Date: _________________________"].forEach((t, i) => { if (!i) page.drawText(who, { x, y: 640, size: 11, font }); page.drawText(t, { x, y: 600 - i * 34, size: 11, font }); });
  col(72, left);
  col(330, right);
  return doc.save();
}
const find = async (left: string, right: string, agency = "Bright Search") => {
  const { pages, sizes } = await readLayout(new Uint8Array(await sample(left, right)));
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
  assert.equal(contractBlocked({ ...k, body: "{{client}}" }, null), null);
  assert.match(contractBlocked({ ...k, file_id: "f" }, null)!, /Client signature/);
  assert.match(contractBlocked({ ...k, file_id: "f", fields: [sig, { ...sig, id: "a", who: "agency" }] }, null)!, /Agency signature/);
  assert.equal(contractBlocked({ ...k, file_id: "f", fields: [sig] }, null), null);
});

test("slides nobody filled in never reach the client", () => {
  const lines = [newLine("month", { name: "SEO", description: "Work" }), newLine("once", { name: " " }), newLine("once", { name: "Audit", optional: true })];
  const slides = starter("We help dentists. ".repeat(40));
  const seen = shownSlides(slides, lines).map((s) => s.layout);
  assert.deepEqual(seen, ["cover", "cards", "services", "steps", "text"]);
  assert.ok(!shownSlides(slides, []).some((s) => s.layout === "services"));
  assert.deepEqual(rowsOf(newSlide("services"), lines).map((i) => [i.title, i.value]), [["SEO", ""], ["Audit", "Optional"]]);
  assert.equal(hasContent(newSlide("numbers", { items: [newItem({ value: "3x" })] }), []), true);
  const copy = copySlides(slides);
  assert.ok(copy.every((s, i) => s.id !== slides[i]!.id && s.heading === slides[i]!.heading));
  assert.ok(firstWords("We help dentists. ".repeat(40)).length <= 400);
  assert.equal(firstWords("Short."), "Short.");
});
