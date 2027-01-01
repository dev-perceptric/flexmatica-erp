import "server-only";
import { PDFDocument } from "pdf-lib";
import type { Look } from "@/lib/brand";
import type { Second } from "@/lib/contracts/place";
import { stampContract } from "@/lib/contracts/stamp";
import type { LiveAgreement } from "@/lib/openAgreement";
import type { LiveQuote } from "@/lib/openQuote";
import { openSheet } from "@/lib/pdfSheet";
import { printContract, printSigned, quotePdf } from "@/lib/quotePdf";
import { rpc } from "./db";

// Everything behind a link as one PDF: the proposal, the quote, the contract and, once it's signed, the record of how. A contract
// of its own is the same without a quote. Before the last signature it's made each time. After it, it's made once: that file is
// kept and given out from then on, with its fingerprint, whatever is renamed or changed in the app later. One signed before we
// kept them (db/057_contract_care.sql) is still made each time, from its locked record.

/** `key` is the code the database checked at the signature, and `words` the fingerprint of a written contract's text. */
type Signature = { name: string; email: string | null; statement: string; at?: string; ip: string | null; browser: string | null; key?: string; words?: string };
type Record_ = {
  signature: Signature & { client: string; version: number; contract: string | null; sha: string | null };
  signature2: Signature | null;
  sent_at: string | null;
  viewed_at: string | null;
  viewed2_at?: string | null;
  /** The emails that took the link to the people who sign. */
  mails?: { to: string; at: string; again: boolean; second: boolean }[];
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
const addTo = (all: PDFDocument) => async (doc: PDFDocument) => (await all.copyPages(doc, doc.getPageIndices())).forEach((p) => all.addPage(p));
const signs = (q: { signed_by: string | null; mark: string | null; initials: string | null; second: Second | null }) => [{ name: q.signed_by ?? "", mark: q.mark, initials: q.initials }, q.second] as const;

/** A PDF, and its fingerprint (SHA-256) when it's the kept copy of something signed. */
export type Made = { file: Uint8Array; sha: string | null };
/** Ten megabytes, the most the database keeps of one. */
const KEEP_MAX = 10 * 1024 * 1024;
async function once(kind: "quote" | "agreement", token: string, signed: boolean, make: () => Promise<Uint8Array>): Promise<Made> {
  if (!signed) return { file: await make(), sha: null };
  const kept = await rpc<{ data: string; sha: string } | null>("signed_file", { p_kind: kind, p_token: token });
  if (kept) return { file: bytes(kept.data), sha: kept.sha };
  const file = await make();
  // Keeping it can fail or be too much. The document still goes out.
  const now = file.length > KEEP_MAX ? null : await rpc<{ data: string; sha: string } | null>("signed_keep", { p_kind: kind, p_token: token, p_data: Buffer.from(file).toString("base64") }).catch((e) => void console.error("Signed copy not kept", e));
  return now ? { file: bytes(now.data), sha: now.sha } : { file, sha: null };
}
export const quoteFile = (token: string, q: LiveQuote, look: Look | null, chosen = false) => once("quote", token, q.state === "signed", () => makeQuote(token, q, look, chosen));
/** A contract that isn't part of a quote. */
export const agreementFile = (token: string, a: LiveAgreement, look: Look | null) => once("agreement", token, a.state === "signed", () => makeAgreement(token, a, look));

async function makeQuote(token: string, q: LiveQuote, look: Look | null, chosen: boolean): Promise<Uint8Array> {
  const ids = [...new Set(q.proposal.filter((s) => s.layout === "picture" && s.image).map((s) => s.image))];
  const [file, record, ...pictures] = await Promise.all([
    q.contract?.file ? rpc<string | null>("contract_file", { p_token: token }) : null,
    q.state === "signed" ? rpc<Record_ | null>("quote_record", { p_token: token }) : null,
    ...ids.map(image),
  ]);
  const quote = await quotePdf(q, look, new Map(ids.flatMap((id, i) => (pictures[i] ? [[id, pictures[i]] as const] : []))), chosen);
  // Leaving the contract out without a word would make an incomplete copy look whole.
  if (q.contract?.file && !file) throw new Error("The contract's file is missing");
  if (!file && !record) return quote;
  const all = await PDFDocument.load(quote);
  const add = addTo(all);
  const [me, second] = signs(q);
  if (file && q.contract) await add(await stampContract(bytes(file), q.contract, me, q.state === "signed", second));
  if (record) {
    const s = record.signature;
    await add(await PDFDocument.load(await recordPdf(q, record, look, { name: `Quote ${q.number}`, title: q.title, currency: q.currency }, [["Quote", `${q.number}, version ${s.version}: ${q.title}`], ["Contract", s.contract], ["Reference", record.ref], ["Contract file fingerprint (SHA-256)", s.sha], ["Contract text fingerprint (SHA-256)", s.words]])));
  }
  return all.save();
}

async function makeAgreement(token: string, a: LiveAgreement, look: Look | null): Promise<Uint8Array> {
  const [file, record] = await Promise.all([a.contract.file ? rpc<string | null>("agreement_file", { p_token: token }) : null, a.state === "signed" ? rpc<Omit<Record_, "signature"> & { signature: Signature; sha: string | null }>("agreement_record", { p_token: token }) : null]);
  if (a.contract.file && !file) throw new Error("The contract's file is missing");
  const [me, second] = signs(a);
  let all: PDFDocument;
  if (file) {
    // A new document around its pages, so it opens under its own name.
    all = await PDFDocument.create();
    await addTo(all)(await stampContract(bytes(file), a.contract, me, a.state === "signed", second));
    all.setTitle(a.name);
    all.setAuthor(a.agency);
  } else {
    const sheet = await openSheet(a, { name: "Contract", title: a.name, agency: a.agency, logo: a.logo, look, currency: "USD" });
    await printContract(sheet, { c: a.contract, terms: a.terms, agency: a.agency, client: a.client });
    await printSigned(sheet, a);
    all = await PDFDocument.load(await sheet.done());
  }
  if (record) await addTo(all)(await PDFDocument.load(await recordPdf(a, { ...record, signature: { ...record.signature, client: a.client } }, look, { name: "Contract", title: a.name, currency: "USD" }, [["Contract", a.name], ["Version", String(a.version)], ["Reference", record.ref], ["Contract file fingerprint (SHA-256)", record.sha], ["Contract text fingerprint (SHA-256)", record.signature.words]])));
  return all.save();
}

type Rows = [string, string | null | undefined][];
type Of = Pick<LiveAgreement, "agency" | "logo"> & { contract: LiveQuote["contract"] };
async function recordPdf(q: Of, r: Omit<Record_, "signature"> & { signature: Signature & { client: string } }, look: Look | null, of: { name: string; title: string; currency: string }, document: Rows) {
  const s = r.signature;
  const s2 = r.signature2;
  const at = (iso: string | null | undefined) => (iso ? `${new Date(iso).toLocaleString("en-US", { timeZone: r.timezone, dateStyle: "long", timeStyle: "medium" })} (${r.timezone})` : "");
  const signer = q.contract?.signer;
  const rows = (x: Signature, when: string | null | undefined): Rows => [["Name", x.name], ["Company", s.client], ["Email", x.email], ["Date", at(when)], ["IP address", x.ip], ["Device", x.browser], ["Statement", x.statement], ["Fingerprint of what was shown (SHA-256)", x.key]];
  // With two people, the first signed at a moment of their own.
  const first = s2 ? s.at : r.signed_at;
  const groups: [string, Rows][] = [
    ["Document", document],
    ["Client signature", rows(s, first)],
    ...(s2 ? [["Second client signature", rows(s2, r.signed_at)] as [string, Rows]] : []),
    // On a written contract it always stands at the end. On a file only where there's a place for it.
    ...(signer?.mark && (!q.contract?.file || q.contract.fields?.some((f) => f.who === "agency" && f.kind === "signature")) ? [["Agency signature", [["Name", signer.name], ["Job title", signer.title], ["Company", q.agency], ["Date", at(r.sent_at)]]] as [string, Rows]] : []),
    ["Activity", [["Sent", at(r.sent_at)], ...(r.mails ?? []).map((m): [string, string] => [`${m.again ? "Reminder" : "Link"} emailed to ${m.to}`, at(m.at)]), ["Viewed", at(r.viewed_at)], ["Viewed by the second signatory", at(r.viewed2_at)], ...(s2 ? [["First signature", at(first)], ["Second signature", at(r.signed_at)]] as Rows : [["Signed", at(r.signed_at)]] as Rows)]],
  ];
  const { gap, need, block, rule, done } = await openSheet([of.title, q.agency, groups], { name: of.name, title: "Signing record", agency: q.agency, logo: q.logo, look, currency: of.currency });
  gap(22);
  block("Signing record", 20, 600);
  for (const [title, list] of groups) {
    gap(14);
    need(60);
    block(title, 12, 600);
    rule();
    for (const [label, value] of list)
      if (value) {
        gap(4);
        block(`${label}: ${value}`, 9.5, 400);
      }
  }
  return done();
}
