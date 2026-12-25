import assert from "node:assert/strict";
import { test } from "node:test";
import { declineWords } from "../src/lib/declines.ts";

test("a refusal says what the client can do, and never that a card is reported stolen", () => {
  assert.equal(declineWords("insufficient_funds"), "Card declined: insufficient funds");
  for (const code of ["stolen_card", "lost_card", "fraudulent", "something_new", null, undefined]) assert.equal(declineWords(code), "Card declined by the bank");
});
