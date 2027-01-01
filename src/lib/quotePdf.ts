import "server-only";
import type { Look } from "./brand";
import { keyTerms, readContract } from "./contracts/doc";
import type { LiveQuote } from "./openQuote";
import type { Second, Sent } from "./contracts/place";
import { UNREADABLE } from "./contracts/stamp";
import { MUTED, openSheet, pdfDate, type Sheet } from "./pdfSheet";
import { planSums, whenWords } from "./plans";
import { percent } from "./raises";
import { filledSlides, rowsOf, shownSlides } from "./proposal";
import { exampleOf, rateWords } from "./rates";
import { BOX, box, counts, offerOf, packOf, priceWords, roomOf, startWords, stayWords, taxesOf, type Every, type Line, EVERIES } from "./quotes";

/** A quote as a PDF: the same boxes and totals as the client's page. */
/** `images` are the proposal's pictures by their id. `chosen`: the client picked a package and extras, so it shows only those. */
export async function quotePdf(q: LiveQuote, look?: Look | null, images = new Map<string, Uint8Array>(), chosen = false): Promise<Uint8Array> {
  const name = q.move ? `Agreement ${q.number}` : `Quote ${q.number}`;
  const sheet = await openSheet(q, { name, title: `${name}: ${q.title}`, agency: q.agency, logo: q.logo, look, currency: q.currency });
  const { need, gap, block, picture, newPage, rule, row, service, money, done } = sheet;
  // The proposal reads as pages of text here; the slides are on the link.
  const slides = shownSlides(filledSlides(q.proposal, q), q.lines).filter((s) => !["cover", "services", "pricing"].includes(s.layout));
  for (const s of slides) {
    gap(24);
    need(90);
    if (s.heading.trim()) block(s.heading.trim(), 16, 600);
    const img = s.layout === "picture" ? images.get(s.image) : undefined;
    if (img) {
      gap(6);
      await picture(img, 300, 200);
    }
    if (s.text.trim()) {
      gap(4);
      block(s.text.trim(), 10.5, 400);
    }
    for (const i of rowsOf(s, q.lines)) {
      gap(7);
      need(34);
      block([i.value.trim(), i.title.trim()].filter(Boolean).join("  "), 10.5, 600);
      if (i.text.trim()) block(i.text.trim(), 10, 400, MUTED);
    }
  }
  if (slides.length) newPage();
  gap(22);
  block(`Prepared for ${q.client}`, 10, 400, MUTED);
  gap(2);
  block(q.title, 20, 600);
  if (q.intro.trim()) {
    gap(6);
    block(q.intro.trim(), 10.5, 400);
  }

  const section = (lines: Line[], every: Every, totals = true) => {
    const mine = lines.filter((l) => l.every === every).sort((a, b) => Number(a.optional) - Number(b.optional));
    if (!mine.length) return;
    gap(20);
    need(80);
    block(BOX[every].title, 12, 600);
    rule();
    for (const l of mine) {
      const rate = l.rate ? { price: l.price, rate: l.rate } : null;
      if (!l.price && !rate) {
        // Nothing to pay reads better in a word than as 0.00.
        need(34);
        gap(5);
        block(l.name + (l.optional && !l.picked ? " (optional, not included)" : ""), 10.5, 600);
        block([priceWords(l, money), l.qty > 1 ? `quantity: ${l.qty}` : ""].filter(Boolean).join(", "), 9.5, 400, MUTED);
        if (l.description.trim()) block(l.description.trim(), 9.5, 400, MUTED);
        rule();
        continue;
      }
      const example = rate && exampleOf(rate, q.currency);
      service(rate ? { ...l, description: [rateWords(rate, q.currency), example ? `Example: ${example}` : "", l.description.trim()].filter(Boolean).join("\n") } : l, l.optional && !l.picked, Boolean(rate));
    }
    if (!totals) return;
    const sum = box(lines, every, q.tax_bp);
    if (sum.tax) {
      row("Subtotal", money(sum.subtotal));
      for (const t of taxesOf(lines, every, q.tax_bp)) row(`Tax ${t.bp / 100}%`, money(t.tax));
    }
    const room = every === "month" ? roomOf(lines, q.tax_bp) : 0;
    row(room ? "Monthly minimum" : BOX[every].total, money(sum.total), true);
    if (room) row("Monthly maximum", money(sum.total + room));
  };
  // How the one-time work is paid, for one set of services.
  const plan = (of: Line[]) => {
    const total = box(of, "once", q.tax_bp).total;
    if (!q.plan.length || !total) return;
    gap(20);
    need(80);
    block("Payment plan", 12, 600);
    rule();
    const sums = planSums(q.plan, total);
    q.plan.forEach((p, i) => row(`${p.name}, ${p.when === "date" ? whenWords(p, "") : whenWords(p, "At signing").toLowerCase()}`, money(sums[i]!)));
  };
  // From the first signature on, the quote is the package they picked. Before it, every package is there with its own totals.
  const fixed = q.turn !== "first";
  const pack = packOf(q.lines, q.packages);
  const offer = q.packages.length ? offerOf(q.lines, pack?.id) : q.lines;
  const lines = fixed ? offer.filter(counts) : offer;
  const both = (of: Line[], totals = true) => EVERIES.forEach((e) => section(of, e, totals));
  if (!q.packages.length || fixed || (chosen && pack)) {
    if (pack) {
      gap(10);
      row("Package", pack.name);
    }
    both(lines);
    plan(lines);
  } else {
    for (const k of q.packages) {
      gap(26);
      need(140);
      block(k.best ? `${k.name} (recommended)` : k.name, 15, 600);
      if (k.text.trim()) block(k.text.trim(), 10, 400, MUTED);
      const own = offerOf(q.lines, k.id).filter((l) => !l.optional);
      both(own);
      plan(own);
    }
    const extras = q.lines.filter((l) => l.optional && !l.package);
    if (extras.length) {
      gap(26);
      need(110);
      block("Optional services", 15, 600);
      both(extras, false);
    }
  }

  gap(18);
  if (q.lines.some((l) => l.every !== "once" && (!fixed || counts(l)))) {
    block(q.move ? `First payment: ${pdfDate(q.move.on)}` : q.renews ? `Replaces the current services from ${pdfDate(q.renews.on)}` : `Billing start: ${startWords(q.starts)}`, 10, 400);
    block(`Minimum term: ${stayWords(q.min_months)}`, 10, 400);
    if (q.yearly_bp) block(`Yearly increase: ${percent(q.yearly_bp)}`, 10, 400);
  }
  if (q.state === "open") block(`Expiry date: ${pdfDate(q.expires_on)}`, 10, 400);
  if (q.terms.trim()) {
    newPage();
    await printContract(sheet, { c: q.contract, terms: q.terms, agency: q.agency, client: q.client });
  }
  await printSigned(sheet, q);
  return done();
}

/** A signature as it was drawn or typed. One whose picture can't be read says so, under the name. */
async function printMark({ picture, block }: Sheet, name: string, mark: string) {
  if (!(await picture(Buffer.from(mark.split(",")[1] ?? "", "base64"), 180, 48))) block(`${name} ${UNREADABLE}`, 12, 400);
}

/** A written contract, with the same parts as on the client's screen (components/ContractView.tsx). */
export async function printContract(sheet: Sheet, { c, terms, agency, client }: { c: Sent | null; terms: string; agency: string; client: string }) {
  const { gap, need, block, row, rule, rich } = sheet;
  const v = c?.values ?? {};
  gap(22);
  block(c?.name ?? "Service agreement", 20, 600);
  gap(10);
  row("Agency", v.agency ?? agency);
  row("Client", v.client ?? client);
  for (const t of keyTerms(v)) {
    if (t.key !== "schedule") row(t.label, t.value);
    else {
      gap(4);
      block(`${t.label}: ${t.value}`, 10, 400);
    }
  }
  rule();
  for (const b of readContract(terms)) {
    gap(b.kind === "heading" ? 16 : b.kind === "item" ? 3 : 7);
    if (b.kind === "heading") need(48);
    rich(b.spans, b.kind === "heading" ? 11.5 : 10, { bold: b.kind === "heading", ...(b.kind === "item" ? { indent: 16, mark: "\u2022" } : {}) });
  }
  const s = c?.signer;
  if (s?.mark) {
    gap(20);
    need(96);
    await printMark(sheet, s.name, s.mark);
    block(`Signed by ${s.name}`, 12, 600);
    block([s.title, `for ${agency}`].filter(Boolean).join(", "), 10, 400, MUTED);
    if (s.on) block(pdfDate(s.on), 10, 400, MUTED);
  }
}

type Signed = { client: string; agree: string; mark: string | null; signed_by: string | null; signed_on: string | null; second: Second | null };
/** The client's signature, or both. */
export async function printSigned(sheet: Sheet, q: Signed) {
  const { gap, need, block } = sheet;
  for (const s of [{ name: q.signed_by, on: q.signed_on, mark: q.mark }, q.second]) {
    if (!s?.name || !s.on) continue;
    gap(18);
    need(96);
    if (s.mark) await printMark(sheet, s.name, s.mark);
    block(`Signed by ${s.name}`, 12, 600);
    block(`${pdfDate(s.on)}, for ${q.client}`, 10, 400, MUTED);
    block(q.agree, 10, 400, MUTED);
  }
}
