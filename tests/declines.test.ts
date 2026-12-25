import assert from "node:assert/strict";
import { test } from "node:test";
import { declineWords, neverAgain } from "../src/lib/declines.ts";

test("a refusal says what the client can do, and never that a card is reported stolen", () => {
  assert.equal(declineWords("insufficient_funds"), "Card declined: insufficient funds");
  for (const code of ["stolen_card", "lost_card", "fraudulent", "something_new", null, undefined]) assert.equal(declineWords(code), "Card declined by the bank");
});

test("a card that can't work again is never tried by itself, a short balance is", () => {
  for (const code of ["lost_card", "stolen_card", "expired_card", "authentication_required", "resource_missing"]) assert.equal(neverAgain(code), true, code);
  for (const code of ["insufficient_funds", "generic_decline", "processing_error", null]) assert.equal(neverAgain(code), false, String(code));
  assert.equal(neverAgain("generic_decline", "do_not_try_again"), true, "the bank's own advice wins");
});
