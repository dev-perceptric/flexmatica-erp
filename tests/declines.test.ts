import assert from "node:assert/strict";
import { test } from "node:test";
import { bankWords, declineWords, neverAgain, neverAgainBank } from "../src/lib/declines.ts";

test("a refusal says what the client can do, and never that a card is reported stolen", () => {
  assert.equal(declineWords("insufficient_funds"), "Card declined: insufficient funds");
  for (const code of ["stolen_card", "lost_card", "fraudulent", "something_new", null, undefined]) assert.equal(declineWords(code), "Card declined by the bank");
});

test("a card that can't work again is never tried by itself, a short balance is", () => {
  for (const code of ["lost_card", "stolen_card", "expired_card", "authentication_required", "resource_missing"]) assert.equal(neverAgain(code), true, code);
  for (const code of ["insufficient_funds", "generic_decline", "processing_error", null]) assert.equal(neverAgain(code), false, String(code));
  assert.equal(neverAgain("generic_decline", "do_not_try_again"), true, "the bank's own advice wins");
});

test("a bank's refusal in words, and only a short balance is tried again", () => {
  assert.equal(bankWords({ code: "insufficient_funds" }), "Bank payment failed: insufficient funds");
  assert.equal(bankWords({ code: "debit_not_authorized" }, true), "Bank payment returned: payment not authorized");
  for (const code of ["something_new", null, undefined]) assert.match(bankWords({ code }), /^Bank payment failed$/);
  assert.equal(neverAgainBank({ code: "insufficient_funds" }), false);
  for (const code of ["account_closed", "no_account", "debit_not_authorized", "bank_account_restricted", "something_new", null]) assert.equal(neverAgainBank({ code }), true, String(code));
});
