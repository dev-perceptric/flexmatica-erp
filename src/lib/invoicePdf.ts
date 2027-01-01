import "server-only";
import type { Look } from "./brand";
import { backWords, METHODS, type OpenInvoice } from "./openBill";
import { invoiceTitle, sidesOf } from "./parties";
import { MUTED, openSheet, pdfDate } from "./pdfSheet";

/** An invoice as a PDF, on the same paper as the quote. */
export async function invoicePdf(i: OpenInvoice, look?: Look | null): Promise<Uint8Array> {
  const title = `${invoiceTitle(i.details, i.tax)} ${i.number}`;
  const sides = sidesOf(i.details, i.agency, i.client);
  const { need, gap, block, rule, row, service, money, columns, done } = await openSheet(i, { name: title, title, agency: i.agency, logo: i.logo, look, currency: i.currency });
  gap(22);
  if (!sides) {
    block(`Billed to ${i.client}`, 10, 400, MUTED);
    gap(2);
  }
  block(title, 20, 600);
  gap(6);
  block(`Invoice date: ${pdfDate(i.on)}`, 10, 400);
  if (i.period_to) block(`Service period: ${pdfDate(i.on)} to ${pdfDate(i.period_to)}`, 10, 400);
  if (sides) {
    gap(18);
    columns(sides);
  }
  gap(20);
  block("Services", 12, 600);
  rule();
  for (const l of i.lines) service(l);
  need(72);
  if (i.tax) {
    row("Subtotal", money(i.subtotal));
    row("Tax", money(i.tax));
  }
  row("Total", money(i.amount), true);
  gap(18);
  const card = i.last4 ? `${(i.brand ?? "card").replace(/\b[a-z]/g, (x) => x.toUpperCase())} ending in ${i.last4}` : null;
  if (i.status === "paid" && i.paid_on) block(`Paid: ${pdfDate(i.paid_on)}, ${card ?? METHODS[i.method ?? "card"]}`, 10, 600);
  else block(`Status: ${i.status === "void" ? "Cancelled" : i.status === "processing" ? `Payment processing${card ? `, ${card}` : ""}` : "Payment due"}`, 10, 600);
  if (i.back) block(backWords(i.back, i.amount, i.currency, pdfDate), 10, 600);
  return done();
}
