import assert from "node:assert/strict";
import { test } from "node:test";
import { detailsOf, invoiceTitle, sidesOf, taxLabel } from "../src/lib/parties.ts";

const none = { bill_name: null, bill_address: null, bill_tax: null };
const full = { bill_name: "Acme LLC", bill_address: "1 Main St\r\n\nNew York", bill_tax: " 12-3 " };

test("both sides in lines, with the tax number's local name", () => {
  const d = detailsOf(undefined, full, none, "US");
  assert.deepEqual(sidesOf(d, "Acme", "Client"), [{ label: "From", name: "Acme LLC", lines: ["1 Main St", "New York", "EIN: 12-3"] }, { label: "Billed to", name: "Client", lines: [] }]);
  assert.equal(sidesOf(detailsOf(undefined, none, { ...none, bill_name: "  " }, "US"), "Acme", "Client"), null);
  assert.deepEqual([taxLabel("AU"), taxLabel("DE"), taxLabel("BR"), taxLabel(null)], ["ABN", "VAT number", "Tax number", "Tax number"]);
});

test("an invoice keeps what it had, side by side", () => {
  const d = detailsOf({ from: { name: "Old LLC" }, to: {} }, full, full, "US");
  assert.deepEqual([d.from, d.to.name], [{ name: "Old LLC" }, "Acme LLC"]);
});

test("a tax invoice is called one where that's the rule", () => {
  const au = detailsOf(undefined, full, none, "AU");
  assert.deepEqual([invoiceTitle(au, 100), invoiceTitle(au, 0), invoiceTitle({ ...au, from: {} }, 100), invoiceTitle({ ...au, country: "US" }, 100), invoiceTitle(undefined, 100)], ["Tax invoice", "Invoice", "Invoice", "Invoice", "Invoice"]);
});
