// The two businesses named on an invoice (docs/logic.md, section 23). An invoice keeps what they were on its day
// (invoice_details in db/022_details.sql). No imports, so tests load it directly.

export type Party = { name?: string; address?: string; tax_id?: string };
export type Details = { country: string | null; from: Party; to: Party };
/** The same three fields as they're stored on the agency and on a client. */
export type Billed = { bill_name: string | null; bill_address: string | null; bill_tax: string | null };
export const BILLED = "bill_name, bill_address, bill_tax";

const VAT = new Set("AT BE BG CY CZ DE DK EE ES FI FR GB GR HR HU IE IM IT LT LU LV MC MT NL NO PL PT RO SE SI SK ZA".split(" "));
const NAMES: Record<string, string> = { AU: "ABN", NZ: "GST number", CA: "GST number", IN: "GSTIN", SG: "GST registration number", US: "EIN", AE: "TRN", CH: "VAT number" };
/** What a business's tax number is called where it is. */
export const taxLabel = (country: string | null) => (country && (NAMES[country] ?? (VAT.has(country) ? "VAT number" : null))) || "Tax number";
/** Where an invoice with tax on it has to be called a tax invoice. */
const TITLED = new Set(["AU", "SG", "IN", "ZA", "AE"]);
export const invoiceTitle = (d: Details | undefined, tax: number) => (tax > 0 && d?.from.tax_id && TITLED.has(d.country ?? "") ? "Tax invoice" : "Invoice");

export const party = (b: Billed): Party => {
  const [name, address, tax_id] = [b.bill_name, b.bill_address, b.bill_tax].map((x) => x?.trim());
  return { ...(name ? { name } : {}), ...(address ? { address } : {}), ...(tax_id ? { tax_id } : {}) };
};
const has = (p: Party | undefined): p is Party => Boolean(p && (p.name || p.address || p.tax_id));
/** What the invoice kept, and what's there now for a side it has nothing of. */
export const detailsOf = (kept: { from?: Party; to?: Party } | undefined, from: Billed, to: Billed, country: string | null): Details => ({ country, from: has(kept?.from) ? kept.from : party(from), to: has(kept?.to) ? kept.to : party(to) });

/** Each side in lines: its name, its address and its tax number. Null when neither has more than a name to show. */
export function sidesOf(d: Details | undefined, agency: string, client: string): { label: string; name: string; lines: string[] }[] | null {
  if (!d || (!has(d.from) && !has(d.to))) return null;
  const side = (label: string, p: Party, name: string, tax: string) => ({ label, name: p.name || name, lines: [...(p.address ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean), ...(p.tax_id ? [`${tax}: ${p.tax_id}`] : [])] });
  return [side("From", d.from, agency, taxLabel(d.country)), side("Billed to", d.to, client, "Tax number")];
}
