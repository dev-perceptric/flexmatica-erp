import assert from "node:assert/strict";
import { test } from "node:test";
import { keepBrand, NO_BRAND, readBrand } from "../src/lib/brand.ts";
import { pickColors } from "../src/lib/brandSite.ts";
import { toCsv } from "../src/lib/csv.ts";
import { parseInput } from "../src/lib/fieldTypes.ts";
import { searchRows } from "../src/lib/listSearch.ts";
import { nameTwice } from "../src/lib/names.ts";
import { plainError } from "../src/lib/plainError.ts";
import { readDay, readMoment } from "../src/lib/readDate.ts";
import { parseTsv, readHeader, textToValue, valueToText } from "../src/lib/sheet.ts";
import { cleanSite, siteLink } from "../src/lib/site.ts";
import { readFilter, writeFilter, type TypedField } from "../src/lib/typedFilter.ts";
import { passes, sortValue, type FilterColumn, type Op } from "../src/lib/viewFilters.ts";

const CLIENTS = [{ label: "Client", fresh: "name", first: true }, { label: "Website", fresh: "domain" }, { label: "Services", fresh: "services" }];
const PEOPLE = [{ label: "Person", fresh: "name", first: true }, { label: "Client", fresh: "company" }, { label: "Email", fresh: "email" }, { label: "Job title", fresh: "title" }];

test("a pasted header says where its columns go", () => {
  const of = (text: string, cols = CLIENTS) => readHeader(parseTsv(text), cols);
  assert.deepEqual(of("Company\tWebsite\nAcme\tacme.com"), [0, 1]);
  assert.deepEqual(of("URL\tPhone\tCompany name\nacme.com\t555\tAcme"), [1, -1, 0]);
  assert.deepEqual(of("Name\tCompany\tE-mail\nAna\tAcme\ta@acme.com", PEOPLE), [0, 1, 2]);
  assert.deepEqual(of("Client\nAcme"), [0]);
  for (const text of ["Acme\tacme.com\nGlobex\tglobex.com", "Website\nacme.com", "Client\tWebsite", "Acme\tWebsite\nGlobex\tx.com", "constructor\ttoString\nx\ty"]) assert.equal(of(text), null, text);
});

test("typed and pasted numbers are read, or refused, never guessed", () => {
  for (const [raw, n] of [["1.500,00 €", 1500], ["$2.5k", 2500], ["(300)", -300], ["1,234.50", 1234.5]] as const) assert.equal(parseInput("currency", raw), n, raw);
  assert.equal(parseInput("percent", "12.5 %"), 12.5);
  for (const raw of ["10-12", "2026-01-02", "call me 2"]) assert.equal(parseInput("number", raw), undefined, raw);
  // A number copied here and pasted here is the same number.
  for (const n of [12.345, -1.234, 1234.567, 0.5, 1500]) assert.equal(textToValue({ type: "currency" }, valueToText(n)), n);
});

test("dates as sheets write them", () => {
  for (const raw of ["2026-03-14", "2026/3/14", "14.03.2026", "14.3.26", "3/14/2026", "14/3/2026", "14-03-2026", "Mar 14, 2026", "March 14 2026", "14 March 2026", "14th of March 2026", "Sat, 14 Mar 2026", "Saturday, March 14, 2026", "14-Mar-26"]) assert.equal(readDay(raw, false, "en-US"), "2026-03-14", raw);
  assert.deepEqual([readDay("3/4/2026", false, "en-US"), readDay("3/4/2026", true, "en-US")], ["2026-03-04", "2026-04-03"]);
  assert.equal(readDay("14 mars 2026", true, "fr-FR"), "2026-03-14");
  assert.equal(readDay("14. März 2026", true, "de-DE"), "2026-03-14");
  for (const raw of ["", "31/02/2026", "13/13/2026", "March 2026", "14 March", "3/14", "45000", "soon", "2026-02-30", "Ma 14, 2026"]) assert.equal(readDay(raw, false, "en-US"), null, raw);
  assert.equal(parseInput("date", "2026-03-14 00:00:00"), "2026-03-14");
  assert.equal(parseInput("date", "next week"), undefined);
});

test("a date with a time", () => {
  const at = new Date(2026, 2, 14, 15, 5).getTime();
  for (const raw of ["2026-03-14T15:05", "2026-03-14 15:05:00", "3/14/2026 3:05 PM", "Mar 14, 2026, 3:05 pm"]) assert.equal(readMoment(raw, false, "en-US")?.getTime(), at, raw);
  assert.equal(readMoment("2026-03-14T15:05:00Z")?.toISOString(), "2026-03-14T15:05:00.000Z");
  for (const raw of ["3/14/2026 25:00", "14:30", "3/14/2026 13:00 pm", "2026-03-14 9"]) assert.equal(readMoment(raw, false, "en-US"), null, raw);
});

test("a website is written one way, and what isn't one is refused", () => {
  for (const [raw, site] of [["https://www.Acme.com/about?x=1", "acme.com"], ["acme.co.uk.", "acme.co.uk"], ["n/a", null], [" - ", null], ["facebook.com/Acme/", "facebook.com/Acme"], ["https://www.facebook.com/profile.php?id=12&x=1", "facebook.com/profile.php?id=12"], ["foo", undefined], ["call first", undefined], ["a@b.com", undefined], ["1.5", undefined]] as const) assert.equal(cleanSite(raw), site, raw);
  assert.equal(textToValue({ type: "text", read: cleanSite }, "no idea yet"), undefined);
  assert.deepEqual([siteLink("acme.com"), siteLink("https://acme.com")], ["https://acme.com", "https://acme.com"]);
  assert.equal(plainError('duplicate key value violates unique constraint "companies_domain"'), "A client with this website already exists");
});

test("two clients with one name can be told apart", () => {
  const made = nameTwice([{ id: "1", name: "Acme", more: "acme.com" }, { id: "2", name: "acme", more: "added May 1" }, { id: "3", name: "acme", more: "added May 1" }, { id: "4", name: "Globex", more: "x" }]);
  assert.deepEqual([...made.values()], ["Acme (acme.com)", "acme (added May 1, 1)", "acme (added May 1, 2)", "Globex"]);
});

type Row = { s: string[] };
const services: FilterColumn<Row> = { type: "text", get: (r) => r.s.join(", "), many: (r) => r.s, joined: true };
test("a field with several choices filters by each of them, and old views keep working", () => {
  const rows: Row[] = [{ s: ["SEO", "Content"] }, { s: ["SEO"] }, { s: ["Ads"] }, { s: [] }];
  const of = (op: Op, values: string[], quant?: "none" | "all") => rows.map((r) => passes(services, r, { key: "s", op, values, quant }));
  assert.deepEqual(of("in", ["SEO"]), [true, true, false, false]);
  assert.deepEqual(of("nin", ["SEO"]), [false, false, true, true]);
  assert.deepEqual(of("in", ["SEO"], "none"), [false, false, true, true]);
  assert.deepEqual(of("in", ["SEO"], "all"), [false, true, false, false]);
  assert.deepEqual(of("in", ["SEO, Content"]), [true, false, false, false], "saved before each choice was compared");
  assert.deepEqual(of("nin", ["SEO, Content"]), [false, true, true, true]);
  assert.deepEqual(of("in", [""]), [false, false, false, true]);
  assert.equal(sortValue(services, rows[0]!, "desc"), "SEO, Content");
  const field: TypedField = { key: "s", label: "Services", type: "text", many: true, joined: true };
  const said = writeFilter({ op: "and", items: [{ key: "s", op: "nin", values: ["SEO"] }] }, [field]);
  assert.equal(said, "Services is not SEO");
  assert.deepEqual(readFilter(said, [field]).group!.items[0], { key: "s", op: "in", values: ["SEO"], quant: "none" });
});

test("search finds names without their accents, and phone numbers however they're written", () => {
  const cols = [{ type: "text" as const, get: (r: { n: string; p: string }) => r.n }, { type: "text" as const, get: (r: { n: string; p: string }) => r.p }];
  const rows = [{ n: "Café Zoë", p: "+44 20 7946 0018" }, { n: "Acme 2026", p: "(555) 010-0200" }];
  const found = (q: string) => searchRows(rows, cols, q).map((r) => r.n);
  for (const q of ["cafe zoe", "CAFÉ", "020 7946 0018", "+442079460018", "0044 20 7946", "7946-0018"]) assert.deepEqual(found(q), ["Café Zoë"], q);
  assert.deepEqual(found("5550100200"), ["Acme 2026"]);
  assert.deepEqual(found("2026"), ["Acme 2026"]);
  assert.deepEqual(found("99999"), []);
});

test("a phone number leaves as it is, and a formula can't run", () => {
  const out = toCsv([["V"], ["+1 (555) 010-0200"], ["-"], ["+1+cmd"], ["=1+1"], ["-2+3"], ["@x"]]);
  assert.deepEqual(out.split("\r\n"), ["V", "+1 (555) 010-0200", "-", "'+1+cmd", "'=1+1", "'-2+3", "'@x"]);
});

test("reading a website keeps what it says nothing about", () => {
  const now = readBrand({ site: "old.test", colors: { primary: "#112233", accent: "#445566" }, fonts: { heading: "Lora", body: "Manrope" }, radius: 20, palette: ["#112233"], about: "We do SEO", style: "bold", wide: true });
  const none = pickColors("body{margin:0}", null);
  assert.deepEqual(none.unsaid, ["primary", "accent"]);
  assert.deepEqual(pickColors("a{color:#0f766e}.btn{background:#f59e0b}", null).unsaid, []);
  const found = readBrand({ site: "new.test", colors: none });
  assert.deepEqual(keepBrand(now, found, [...none.unsaid, "heading", "body", "radius", "about"]), { ...now, site: "new.test" });
  const red = readBrand({ site: "new.test", colors: { primary: "#ff0000", accent: "#00ff00" }, palette: ["#ff0000"] });
  assert.deepEqual(keepBrand(now, red, ["heading", "body"]), { ...red, fonts: now.fonts, style: "bold", wide: true });
  assert.equal(NO_BRAND.site, "");
});
