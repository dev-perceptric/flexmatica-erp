import assert from "node:assert/strict";
import { test } from "node:test";
import type { Line } from "../src/lib/quotes.ts";
import { readMoney, recoin, readWhole } from "../src/lib/readMoney.ts";

test("a price is read the way people write it, never 100 times too high", () => {
  for (const [text, cents] of [["1500,50", 150_050], ["1.500,00", 150_000], ["1,500.50", 150_050], ["1500", 150_000], ["1 500", 150_000], ["0,5", 50], ["0", 0]] as const) assert.equal(readMoney(text, "EUR"), cents, text);
  assert.equal(readMoney("1500", "JPY"), 1500);
  assert.equal(readMoney("1.500", "EUR"), 150_000);
  assert.equal(readMoney("1.500", "KWD"), 1500);
  for (const text of ["", "abc", "1,2,3.4.5", "12 or 13"]) assert.equal(readMoney(text, "EUR"), null, text);
});
test("a copy in another currency keeps the number", () => {
  const line: Line = { id: "a", name: "SEO", description: "", qty: 1, price: 150_000, every: "month", optional: false, picked: false, rate: { kind: "unit", unit: "article", each: 5000, most: 200_000 } };
  const q = { lines: [line], plan: [{ id: "p", name: "First", when: "sign" as const, amount: 100_000 }] };
  const yen = recoin(q as never, "USD", "JPY") as typeof q;
  assert.deepEqual([yen.lines[0]!.price, yen.lines[0]!.rate, yen.plan[0]!.amount], [1500, { kind: "unit", unit: "article", each: 50, most: 2000 }, 1000]);
  assert.equal(recoin(q as never, "USD", "EUR"), q);
});

test("half a quantity is refused, never ten times as much", () => {
  for (const t of ["2.5", "2,5", "7.5", "0", "-3", "", "two", "12000"]) assert.equal(readWhole(t, 9999), null, t);
  assert.deepEqual(["2", " 12 ", "1,500"].map((t) => readWhole(t, 9999)), [2, 12, 1500]);
  assert.equal(readWhole("100", 99), null);
});
