import "server-only";
import type { Look } from "./brand";
import type { LiveQuote } from "./openQuote";
import { MUTED, openSheet, pdfDate } from "./pdfSheet";
import { BOX, box, startWords, stayWords, type Every } from "./quotes";

/** A quote as a PDF: the same boxes and totals as the client's page. */
export async function quotePdf(q: LiveQuote, look?: Look | null): Promise<Uint8Array> {
  const { need, gap, block, rule, row, service, money, done } = await openSheet(q, { name: `Quote ${q.number}`, title: `Quote ${q.number}: ${q.title}`, agency: q.agency, logo: q.logo, look, currency: q.currency });
  gap(22);
  block(`Prepared for ${q.client}`, 10, 400, MUTED);
  gap(2);
  block(q.title, 20, 600);
  if (q.intro.trim()) {
    gap(6);
    block(q.intro.trim(), 10.5, 400);
  }

  const lines = q.state === "signed" ? q.lines.filter((l) => !l.optional || l.picked) : q.lines;
  const section = (every: Every) => {
    const mine = lines.filter((l) => l.every === every).sort((a, b) => Number(a.optional) - Number(b.optional));
    if (!mine.length) return;
    gap(20);
    need(80);
    block(BOX[every].title, 12, 600);
    rule();
    for (const l of mine) service(l, l.optional && !l.picked);
    const sum = box(lines, every, q.tax_bp);
    if (sum.tax) {
      row("Subtotal", money(sum.subtotal));
      row(`Tax ${q.tax_bp / 100}%`, money(sum.tax));
    }
    row(BOX[every].total, money(sum.total), true);
  };
  section("month");
  section("once");

  gap(18);
  if (lines.some((l) => l.every === "month")) {
    block(`Billing start: ${startWords(q.starts)}`, 10, 400);
    block(`Minimum term: ${stayWords(q.min_months)}`, 10, 400);
  }
  if (q.state === "open") block(`Expiry date: ${pdfDate(q.expires_on)}`, 10, 400);
  if (q.terms.trim()) {
    gap(20);
    need(60);
    block("Service agreement", 12, 600);
    gap(2);
    block(q.terms.trim(), 9.5, 400);
  }
  if (q.signed_by && q.signed_on) {
    gap(18);
    need(48);
    block(`Signed by ${q.signed_by}`, 12, 600);
    block(`${pdfDate(q.signed_on)}, for ${q.client}`, 10, 400, MUTED);
    block(q.agree, 10, 400, MUTED);
  }
  return done();
}
