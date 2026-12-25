import "server-only";
import { PDFDocument } from "pdf-lib";
import type { Look } from "@/lib/brand";
import { stampContract } from "@/lib/contracts/stamp";
import type { LiveQuote } from "@/lib/openQuote";
import { openSheet } from "@/lib/pdfSheet";
import { quotePdf } from "@/lib/quotePdf";
import { rpc } from "./db";

// Everything behind a quote's link as one PDF: the proposal, the quote, the contract and, once it's signed, the record of
// how. It's made from the locked quote each time, so it's the same document whenever someone asks.

type Record_ = {
  signature: { name: string; email: string | null; client: string; statement: string; version: number; ip: string | null; browser: string | null; contract: string | null; sha: string | null };
  sent_at: string | null;
  viewed_at: string | null;
  signed_at: string;
  timezone: string;
  ref: string;
};
const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));
/** A proposal's picture. */
export const image = async (id: string) => {
  const data = /^[0-9a-f-]{36}$/.test(id) ? await rpc<string | null>("image_open", { p_id: id }).catch(() => null) : null;
  return data ? bytes(data) : null;
};

export async function quoteFile(token: string, q: LiveQuote, look: Look | null): Promise<Uint8Array> {
  const ids = [...new Set(q.proposal.filter((s) => s.layout === "picture" && s.image).map((s) => s.image))];
  const [file, record, ...pictures] = await Promise.all([
    q.contract?.file ? rpc<string | null>("contract_file", { p_token: token }) : null,
    q.state === "signed" ? rpc<Record_ | null>("quote_record", { p_token: token }) : null,
    ...ids.map(image),
  ]);
  const quote = await quotePdf(q, look, new Map(ids.flatMap((id, i) => (pictures[i] ? [[id, pictures[i]] as const] : []))));
  // Leaving the contract out without a word would make an incomplete copy look whole.
  if (q.contract?.file && !file) throw new Error("The contract's file is missing");
  if (!file && !record) return quote;
  const all = await PDFDocument.load(quote);
  const add = async (doc: PDFDocument) => (await all.copyPages(doc, doc.getPageIndices())).forEach((p) => all.addPage(p));
  if (file && q.contract) await add(await stampContract(bytes(file), q.contract, { name: q.signed_by ?? "", mark: q.mark, initials: q.initials }, q.state === "signed"));
  if (record) await add(await PDFDocument.load(await recordPdf(q, record, look)));
  return all.save();
}

async function recordPdf(q: LiveQuote, r: Record_, look: Look | null) {
  const s = r.signature;
  const at = (iso: string | null) => (iso ? `${new Date(iso).toLocaleString("en-US", { timeZone: r.timezone, dateStyle: "long", timeStyle: "medium" })} (${r.timezone})` : "");
  const signer = q.contract?.signer;
  const groups: [string, [string, string | null | undefined][]][] = [
    ["Document", [["Quote", `${q.number}, version ${s.version}: ${q.title}`], ["Contract", s.contract], ["Reference", r.ref], ["Contract file fingerprint (SHA-256)", s.sha]]],
    ["Client signature", [["Name", s.name], ["Company", s.client], ["Email", s.email], ["Date", at(r.signed_at)], ["IP address", s.ip], ["Device", s.browser], ["Statement", s.statement]]],
    ...(signer?.mark && q.contract?.fields?.some((f) => f.who === "agency" && f.kind === "signature") ? [["Agency signature", [["Name", signer.name], ["Job title", signer.title], ["Company", q.agency], ["Date", at(r.sent_at)]]] as [string, [string, string | undefined][]]] : []),
    ["Activity", [["Sent", at(r.sent_at)], ["Viewed", at(r.viewed_at)], ["Signed", at(r.signed_at)]]],
  ];
  const { gap, need, block, rule, done } = await openSheet([q.title, q.agency, groups], { name: `Quote ${q.number}`, title: "Signing record", agency: q.agency, logo: q.logo, look, currency: q.currency });
  gap(22);
  block("Signing record", 20, 600);
  for (const [title, rows] of groups) {
    gap(14);
    need(60);
    block(title, 12, 600);
    rule();
    for (const [label, value] of rows)
      if (value) {
        gap(4);
        block(`${label}: ${value}`, 9.5, 400);
      }
  }
  return done();
}
