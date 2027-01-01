import assert from "node:assert/strict";
import { test } from "node:test";
import { LAYOUTS, newItem, newSlide, shownSlides } from "../src/lib/proposal.ts";
import { starters } from "../src/lib/starters.ts";
import { ANSWER, honest, known, numbersIn, place, readPartial, readWritten, sizeAll, soFar, stoppedAt, unsure, upTo } from "../src/lib/writing.ts";

const full = { title: 'SEO for "Acme"', slides: [{ from: "a", layout: "cover", heading: "Plan \u00e9 \\ /", text: "Line\nnext", items: [] }, { from: "b", layout: "cards", heading: "Goals", text: "", items: [{ title: "One", text: "First", value: "" }] }], reply: "Done", missing: ["Photos"], n: [1.5, -2, true, null] };

test("an answer reads at every point while it arrives, and never goes back", () => {
  for (const s of [JSON.stringify(full), JSON.stringify(full, null, 2), JSON.stringify(full).replace("é", "\\u00e9")]) {
    let before = 0;
    for (let i = 0; i <= s.length; i++) {
      const w = readWritten(readPartial(s.slice(0, i)));
      const size = w.slides.length + w.slides.reduce((n, x) => n + x.items.length, 0);
      assert.ok(size >= before);
      before = size;
    }
    assert.deepEqual(readPartial(s), JSON.parse(s));
  }
  assert.equal(readPartial(""), undefined);
  assert.deepEqual(readWritten("junk").slides, []);
});

test("written slides keep the template's ids and pictures", () => {
  const pic = "11111111-1111-4111-8111-111111111111";
  const before = [newSlide("cover", { id: "a", image: pic }), newSlide("team", { id: "t", items: [newItem({ title: "Ana Ruiz", image: pic })] })];
  const w = readWritten({ slides: [
    { from: "a", layout: "cover", heading: "H", text: "", items: [{ title: "x", text: "", value: "" }] },
    { from: "t", layout: "team", heading: "Team", text: "", items: [{ title: "ana ruiz", text: "Lead", value: "9" }] },
    { from: "a", layout: "nonsense", heading: "Twice", text: "T", items: [] },
    { from: "", layout: "steps", heading: "New", text: "", items: Array(9).fill({ title: "s", text: "", value: "" }) },
  ] });
  const s = place(w.slides, before, "run1");
  assert.deepEqual(s.map((x) => x.id), ["a", "t", "run1-3", "run1-4"]);
  assert.equal(s[0]!.image, pic);
  assert.deepEqual(s[0]!.items, []);
  assert.deepEqual(s[1]!.items, [{ title: "ana ruiz", text: "Lead", value: "", image: pic }]);
  assert.equal(s[2]!.layout, "text");
  assert.equal(s[3]!.items.length, 5);
});

test("what nobody told us doesn't get through", () => {
  assert.deepEqual(numbersIn("$1,250.00, 1 250 and 12.5% in 2025."), ["1250", "1250", "12.5", "2025"]);
  const k = known('Traffic grew +42% to 1,250 visits. "They doubled our bookings," said Ana Ruiz. Budget 3000');
  const slides = [
    newSlide("numbers", { id: "n", items: [newItem({ title: "Traffic", value: "+42%" }), newItem({ title: "Leads", value: "+312%" }), newItem({ title: "Lots", value: "many" })] }),
    newSlide("quote", { id: "q", text: "They doubled our bookings", items: [newItem({ title: "Ana Ruiz" }), newItem({ title: "Bob" })] }),
    newSlide("quote", { id: "x", text: "Best agency ever", items: [newItem({ title: "Ana Ruiz" })] }),
    newSlide("team", { id: "t", items: [newItem({ title: "Ana Ruiz" }), newItem({ title: "Eve Smith" })] }),
    newSlide("text", { id: "w", text: "From 1250 visits, we expect 85% more in 2027, for $900 over 3 months." }),
  ];
  const s = honest(slides, k);
  assert.deepEqual(s.map((x) => x.items.map((i) => i.title)), [["Traffic"], ["Ana Ruiz"], [], ["Ana Ruiz"], []]);
  assert.deepEqual([s[1]!.text, s[2]!.text], ["They doubled our bookings", ""]);
  assert.deepEqual(unsure(s, k), ["85%", "2027", "$900"]);
  assert.deepEqual(soFar(slides.slice(0, 1), k)[0]!.items, []);
});

test("stopping keeps whole slides and the template's rest", () => {
  const before = ["a", "b", "c"].map((id) => newSlide("text", { id, text: "old" }));
  const s = stoppedAt([newSlide("text", { id: "a", text: "new" }), newSlide("text", { id: "b", text: "ne" })], before);
  assert.deepEqual(s.map((x) => [x.id, x.text]), [["a", "new"], ["b", "old"], ["c", "old"]]);
});

test("words appear letter by letter and end complete", () => {
  const s = [newSlide("cards", { id: "a", heading: "Goals", text: "Intro", items: [newItem({ title: "One", text: "First" })] }), newSlide("text", { id: "b", text: "End" })];
  let last = 0;
  for (let n = 0; n <= sizeAll(s); n++) {
    const size = JSON.stringify(upTo(s, n)).length;
    assert.ok(size >= last);
    last = size;
  }
  assert.deepEqual(upTo(s, sizeAll(s)), s);
});

test("every starter has slides, and nothing in it is made up", () => {
  for (const focus of ["seo", "ads", "social", "content", "web", "full", "other"] as const) {
    const all = starters("We help dentists.", focus);
    assert.equal(new Set(all.map((s) => s.key)).size, all.length);
    for (const s of all) {
      const slides = s.slides();
      assert.ok(slides.length <= 30 && slides[0]!.layout === "cover" && s.about.length <= 300 && s.guide.length <= 4000);
      assert.ok(shownSlides(slides, []).length >= 2, `${focus} ${s.key}`);
      assert.ok(slides.filter((x) => ["numbers", "chart", "quote", "team"].includes(x.layout)).every((x) => x.items.every((i) => !i.title && !i.value)));
    }
  }
  assert.deepEqual((ANSWER.properties.slides as { items: { properties: { layout: { enum: unknown } } } }).items.properties.layout.enum, LAYOUTS);
});

test("a number that only stands for something else doesn't prove a result", () => {
  const k = known("42 Main Street. Results within 90 days, with a team of 3. Bookings grew 57% and revenue $900.");
  const numbers = { id: "n", layout: "numbers" as const, heading: "", text: "", image: "", items: [] as { id: string; title: string; text: string; value: string }[] };
  const item = (value: string) => ({ id: value, title: "Leads", text: "", value });
  const s = honest([{ ...numbers, items: ["90%", "3x", "42%", "57%", "$900", "90", "85%"].map(item) }], k);
  // A number nobody gave is out. One that's there with another meaning stays, for a person to check.
  assert.deepEqual(s[0]!.items.map((i) => i.value), ["90%", "3x", "42%", "57%", "$900", "90"]);
  assert.deepEqual(unsure(s, k), ["90%", "3x", "42%", "90"]);
});
