import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeText } from "../src/lib/decodeText.ts";
import { readNumber } from "../src/lib/readNumber.ts";

test("numbers as people write them", () => {
  for (const [text, n] of [["1800", 1800], ["$1,800.00", 1800], ["1.800,50 €", 1800.5], ["1 800,5", 1800.5], ["1\u00a0800", 1800], ["1'800.20", 1800.2], ["2.5k", 2500], ["$2.5k", 2500], ["1.2M", 1200000], ["12,5", 12.5], ["1,500", 1500], ["1,234,567", 1234567], ["1.234.567", 1234567], ["(500)", -500], ["-500", -500], ["500-", -500], ["US$ 99", 99], ["99 zł", 99], ["0,500", 0.5], [".5", 0.5], ["1,00,000", 100000], ["12,00,000.50", 1200000.5], ["0", 0], ["50.-", 50], ["1.005k", 1005]] as const)
    assert.equal(readNumber(text), n, text);
  assert.equal(readNumber("1.500"), 1.5);
  assert.equal(readNumber("1.500", { money: true }), 1500);
  assert.equal(readNumber("0.500", { money: true }), 0.5);
});
test("what isn't clearly one number is refused", () => {
  for (const text of ["", "abc", "1.2.3", "1,2,3", "12 to 15", "5 x 100", "1.23,45.6", "2026-01-02", "10/12", "$", "1 80", "SEO 500", "50%"]) assert.equal(readNumber(text), null, text);
});
test("files in the ways Excel saves them", () => {
  const le = (s: string) => new Uint8Array(Buffer.from(s, "utf16le"));
  assert.equal(decodeText(new TextEncoder().encode("\ufeffCafé")), "Café");
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, ...le("Café\t1")])), "Café\t1");
  assert.equal(decodeText(le("Café Nord\t1")), "Café Nord\t1");
  assert.equal(decodeText(new Uint8Array(Buffer.from("Café", "latin1"))), "Café");
  assert.equal(decodeText(new Uint8Array()), "");
});
