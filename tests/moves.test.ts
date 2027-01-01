import assert from "node:assert/strict";
import { test } from "node:test";
import { toXlsx } from "../src/lib/exportFile.ts";
import { drafts, moveState, nextOn, orderOf, problemOf, readDay, readPrice, readSheet, readText, readXlsx, rowOf, type Read } from "../src/lib/moves.ts";

const us: Read = { today: "2026-12-26", currency: "USD", dayFirst: false };
const rows = (text: string, read = us) => drafts(readSheet(readText(text), read), read);

test("a sheet with a header: one row per client, more rows are more services", () => {
  const d = rows("Client,Contact,Email,Service,Monthly price,Next charge day\nHarbor Law,Dana Reyes,dana@harbor.test,SEO,\"$1,800.00\",1/15/2027\nHarbor Law,,,Google Ads,900,\nBlue Fern,Ira Fox,Ira@Fern.test,Social,650.5,15\n,,,Newsletter,120,\nTotal,,,,3470.5,\n");
  assert.equal(d.length, 2);
  assert.deepEqual(rowOf(d[0]!, 0), { client: "Harbor Law", person: "Dana Reyes", email: "dana@harbor.test", on: "2027-01-15", tax_bp: 0, lines: [{ name: "SEO", price: 180_000 }, { name: "Google Ads", price: 90_000 }] });
  assert.deepEqual(rowOf(d[1]!, 2000), { client: "Blue Fern", person: "Ira Fox", email: "ira@fern.test", on: "2027-01-15", tax_bp: 2000, lines: [{ name: "Social", price: 65_050 }, { name: "Newsletter", price: 12_000 }] });
  assert.ok(d.every((x) => problemOf(x, 0, us.today) === null));
});

test("columns of other tools' exports, and a title above the header", () => {
  const s = readSheet(readText("Subscriptions\nid,Customer ID,Customer Email,Customer Name,Plan,Amount,Current Period End (UTC)\nsub_1,cus_1,a@b.test,Acme,SEO retainer,1800.00,2027-01-15 10:22\n"), us);
  assert.deepEqual(s.map, { client: 3, person: -1, email: 2, service: 4, price: 5, day: 6 });
  assert.equal(drafts(s, us)[0]!.on, "2027-01-15");
  assert.deepEqual(readSheet(readText("company_name\tcontact_name\temail_address\tproduct\tmonthly_fee\tnext_payment_date"), us).map, { client: 0, person: 1, email: 2, service: 3, price: 4, day: 5 });
});

test("without a header, by what's in the cells", () => {
  const s = readSheet(readText("Acme\tDana\td@a.test\tSEO\t1800\t2027-01-15\nBolt\tIra\ti@b.test\tSEO\t950\t2027-01-20"), us);
  assert.equal(s.head, null);
  assert.deepEqual(s.map, { client: 0, person: 1, email: 2, service: 3, price: 4, day: 5 });
});

test("prices the way people write them", () => {
  for (const [text, want] of [["$1,800.00", 180_000], ["1.800,00 €", 180_000], ["1800/mo", 180_000], ["USD 1,800", 180_000], ["1.800", 180_000], ["650,5", 65_050], ["12.5", 1250], ["1 200", 120_000], ["", null], ["free", null], ["-5", null]] as const) assert.equal(readPrice(text, "USD"), want, text);
  assert.equal(readPrice("¥180,000", "JPY"), 180_000);
});

test("days the way people write them", () => {
  for (const [text, want] of [["2027-01-15", "2027-01-15"], ["1/15/2027", "2027-01-15"], ["1-15-2027", "2027-01-15"], ["15 Jan 2027", "2027-01-15"], ["15-Jan-27", "2027-01-15"], ["Jan 15", "2027-01-15"], ["15th", "2027-01-15"], ["31", "2026-12-31"], ["26", "2027-01-26"], ["1", "2027-01-01"], ["46402", "2027-01-15"], ["2027-01-15T09:00:00Z", "2027-01-15"], ["32", null], ["soon", null], ["", null]] as const) assert.equal(readDay(text, us), want, text);
  assert.equal(readDay("3/4/2027", { ...us, dayFirst: true }), "2027-04-03");
  assert.equal(nextOn("2027-01-30", 31), "2027-01-31");
  assert.equal(nextOn("2027-01-31", 31), "2027-02-28");
  // One date that can only be read one way settles the column.
  assert.equal(orderOf(["3/4/2027", "15/4/2027"], false), true);
  assert.equal(orderOf(["3/4/2027", "4/15/2027"], true), false);
});

test("a day that has passed becomes the next one, and says so", () => {
  const [d] = rows("Client,Email,Service,Price,Next payment\nAcme,a@b.test,SEO,100,12/15/2026");
  assert.deepEqual([d!.on, d!.was], ["2027-01-15", "2026-12-15"]);
});

test("an Excel file reads like the same text", () => {
  const grid = [["Client", "Email", "Service", "Monthly price", "Next payment"], ["Smith & Sons <Ltd>", "a@b.test", "SEO", 1800.5, 46402], ["Bolt", "b@b.test", "", 90, null]];
  const read = readXlsx(toXlsx(grid));
  assert.deepEqual(read[1], ["Smith & Sons <Ltd>", "a@b.test", "SEO", "1800.5", "46402"]);
  const [d, e] = drafts(readSheet(read, us), us);
  assert.deepEqual([d!.client, d!.items[0]!.price, d!.on], ["Smith & Sons <Ltd>", 180_050, "2027-01-15"]);
  assert.equal(problemOf(e!, 0, us.today)!.why, "First payment date required");
  assert.throws(() => readXlsx(new Uint8Array([1, 2, 3])));
});

test("what's wrong with a row", () => {
  const good = rows("Client,Email,Service,Price,Next payment\nAcme,a@b.test,SEO,100,2027-01-15")[0]!;
  const why = (more: object) => problemOf({ ...good, ...more }, 0, us.today)?.why;
  assert.equal(why({}), undefined);
  assert.equal(why({ client: " " }), "Client name required");
  assert.equal(why({ email: "a@b" }), "Email address required");
  assert.equal(why({ on: us.today }), "First payment date must be in the future");
  assert.equal(why({ on: "2028-02-01" }), "First payment date must be within a year");
  assert.equal(why({ items: [{ id: "a", name: "", price: 5 }] }), "Service name required");
  assert.equal(why({ items: [{ id: "a", name: "SEO", price: 0 }] }), "Monthly price required");
  assert.equal(why({ items: [{ id: "a", name: "SEO", price: 49 }] }), "Total below the card payment minimum");
});

test("where a client stands", () => {
  const q = { status: "sent", expires_on: "2027-02-01", pay_by: null, paid_at: null };
  const at = (more: object, closed = false) => moveState({ ...q, ...more }, closed, us.today);
  assert.deepEqual([at({}), at({ status: "viewed" }), at({ status: "declined" }), at({ status: "signed", pay_by: "2027-01-01" }), at({ status: "signed", pay_by: "2026-12-01" }), at({ expires_on: "2026-12-01" }), at({ paid_at: "x" }), at({ status: "signed" }, true)], ["sent", "viewed", "changes", "confirmed", "expired", "expired", "ready", "closed"]);
});

test("titles nobody knows: the columns are found by what's in them", () => {
  const s = readSheet(readText("Account,Lead,Reach,Work,Fee,Bills\nAcme,Dana Reyes,d@a.test,SEO,$1800.00,1/15/2027\nBolt,Ira Fox,i@b.test,SEO,$950.00,1/20/2027\n"), us);
  assert.deepEqual([s.map, s.rows.length], [{ client: 0, person: 1, email: 2, service: 3, price: 4, day: 5 }, 2]);
  const t = readSheet(readText("Firma,Wer,Wohin,Was\nAcme,Dana Reyes,d@a.test,SEO\nBolt,Ira Fox,i@b.test,SEO\n"), us);
  assert.deepEqual([t.head?.[0], t.map], ["Firma", { client: 0, person: 1, email: 2, service: 3, price: -1, day: -1 }]);
});

test("a sheet with semicolons or tabs, and commas inside a cell", () => {
  assert.deepEqual(readText('Client;"Service, kind";Price\r\nBloom;SEO, local;1.200,00'), [["Client", "Service, kind", "Price"], ["Bloom", "SEO, local", "1.200,00"]]);
  assert.deepEqual(readText("Client\tPrice\nBloom; Co\t5"), [["Client", "Price"], ["Bloom; Co", "5"]]);
  assert.deepEqual(readText('"A;B;C;D",Price\nBloom,5'), [["A;B;C;D", "Price"], ["Bloom", "5"]]);
});

/** What one client costs a month, or why the row is held for a look. */
const held = (text: string, read = us) => rows(text, read).map((d) => [d.client, d.person, d.items.map((i) => i.price), problemOf(d, 0, read.today, read.currency)?.why ?? "ready"]);

test("a price that isn't monthly is held, and never read as a monthly one", () => {
  // A column that says how often, under any name or none, and never as the contact.
  for (const name of ["Interval", "Billing frequency", "Terms", "Billed"])
    assert.deepEqual(held(`Client,Email,Service,Amount,${name},Next payment\nHarbor Law,a@h.test,SEO,12000.00,year,2027-01-15\nBlue Fern,b@f.test,Ads,2700,quarter,2027-01-15\nBolt,c@b.test,Ads,900,month,2027-01-15`), [
      ["Harbor Law", "", [0], "Yearly price: enter the monthly one"], ["Blue Fern", "", [0], "Quarterly price: enter the monthly one"], ["Bolt", "", [90_000], "ready"],
    ], name);
  assert.deepEqual(held("Acme\td@a.test\tSEO\t12000\tyearly\t2027-01-15\nBolt\ti@b.test\tSEO\t950\tmonthly\t2027-01-20").map((x) => [x[1], x[3]]), [["", "Yearly price: enter the monthly one"], ["", "ready"]]);
  const price = (cell: string, head = "Price", service = "SEO") => held(`Client,Email,Service,${head},Next payment\nAcme,a@b.test,${service},"${cell}",2027-01-15`)[0]!.slice(2);
  for (const cell of ["$12,000/yr", "$12000 per year", "12000 annually", "12,000 p.a."]) assert.deepEqual(price(cell), [[0], "Yearly price: enter the monthly one"], cell);
  assert.deepEqual(price("2700 / quarter"), [[0], "Quarterly price: enter the monthly one"]);
  assert.deepEqual(price("200/week"), [[0], "Weekly price: enter the monthly one"]);
  assert.deepEqual(price("500 one-time"), [[0], "One-time price: enter the monthly one"]);
  assert.deepEqual(price("12000", "Annual price"), [[0], "Yearly price: enter the monthly one"]);
  assert.deepEqual(price("12000", "Price (yearly)"), [[0], "Yearly price: enter the monthly one"]);
  assert.deepEqual(price("12000", "Price", "Hosting yearly"), [[0], "Yearly price: enter the monthly one"]);
  assert.deepEqual(price("120", "Monthly price", "Annual report"), [[12_000], "ready"]);
  for (const cell of ["$1,800/mo", "1800 per month", "1,800 monthly", "1800 pm", "€1.800,00/month"]) assert.deepEqual(held(`Client,Email,Service,Price,Next payment\nAcme,a@b.test,SEO,"${cell}",2027-01-15`, { ...us, currency: cell[0] === "€" ? "EUR" : "USD" })[0]!.slice(2), [[180_000], "ready"], cell);
  // Three of a month is a quarter, and words nobody knows are asked about.
  assert.equal(held("Client,Email,Service,Amount,Interval,Interval Count,Next payment\nAcme,a@b.test,SEO,2700,month,3,2027-01-15")[0]![3], 'Check how often it\'s billed: "3"');
  assert.equal(held("Client,Email,Service,Amount,Interval,Interval Count,Next payment\nAcme,a@b.test,SEO,2700,month,1,2027-01-15")[0]![3], "ready");
  assert.equal(held("Client,Email,Service,Amount,Interval,Next payment\nAcme,a@b.test,SEO,2700,each term,2027-01-15")[0]![3], 'Check how often it\'s billed: "each term"');
  // Entering the monthly price is all it takes.
  const [d] = rows("Client,Email,Service,Price,Next payment\nAcme,a@b.test,SEO,$12000/yr,2027-01-15");
  assert.equal(problemOf({ ...d!, items: [{ ...d!.items[0]!, price: 100_000 }] }, 0, us.today), null);
});

test("a status is never the contact", () => {
  assert.deepEqual(held("Client,Email,Service,Amount,State,Next payment\nAcme,a@b.test,SEO,100,active,2027-01-15\nBolt,c@b.test,Ads,100,past_due,2027-01-15").map((x) => x[1]), ["", ""]);
});

test("a price with something else in it is asked about, and another currency is named", () => {
  const price = (cell: string, currency = "USD") => held(`Client,Email,Service,Price,Next payment\nAcme,a@b.test,SEO,"${cell}",2027-01-15`, { ...us, currency })[0]!.slice(2);
  for (const cell of ["1,800 + 20% VAT", "2 x $500", "(500)", "1800-2000", "10%"]) assert.deepEqual(price(cell), [[0], `Check price: "${cell}"`], cell);
  assert.deepEqual(price("$1.5k"), [[150_000], "ready"]);
  assert.deepEqual(price("€1800"), [[0], "Price in EUR: enter it in USD"]);
  assert.deepEqual(price("1800 GBP"), [[0], "Price in GBP: enter it in USD"]);
  assert.deepEqual(price("CA$1800"), [[0], "Price in CAD: enter it in USD"]);
  assert.deepEqual(price("$1800", "CAD"), [[180_000], "ready"]);
  assert.deepEqual(price("1800 kr", "NOK"), [[180_000], "ready"]);
  assert.equal(held("Client,Email,Service,Amount,Currency,Next payment\nAcme,a@b.test,SEO,100,eur,2027-01-15")[0]![3], "Price in EUR: enter it in USD");
});

test("two clients under one name stay two, and two days for one client are asked about", () => {
  const two = rows("Client,Email,Service,Price,Next payment\nSmith Dental,al@austin.test,SEO,500,2027-01-15\nSmith Dental,bo@boston.test,Ads,900,2027-01-28\nSmith Dental,al@austin.test,Blog,100,");
  assert.deepEqual(two.map((d) => [d.email, d.on, d.items.map((i) => i.price)]), [["al@austin.test", "2027-01-15", [50_000, 10_000]], ["bo@boston.test", "2027-01-28", [90_000]]]);
  const [d, ...rest] = rows("Client,Email,Service,Price,Next payment\nAcme,a@b.test,SEO,500,2027-01-15\nAcme,,Ads,900,2027-01-28\nAcme,,Blog,900,2027-01-15");
  assert.equal(rest.length, 0);
  assert.deepEqual([d!.on, problemOf(d!, 0, us.today)?.why], [null, "Two payment dates"]);
  assert.equal(rows("Client,Email,Service,Price,Next payment\nAcme,a@b.test,SEO,500,\nAcme,,Ads,900,2027-01-28")[0]!.on, "2027-01-28");
});

test("a row with the total is nobody's service", () => {
  for (const last of [",,Total,500,", ",,Subtotal:,500,", ",,Sum,500,", ",,,500,", "Total,,,500,", "Grand total,,,500,"])
    assert.deepEqual(held(`Client,Email,Service,Price,Next payment\nAcme,a@b.test,SEO,500,2027-01-15\n${last}`), [["Acme", "", [50_000], "ready"]], last);
  assert.equal(rows("Client,Email,Service,Price,Next payment\nTotal Fitness,a@b.test,SEO,500,2027-01-15").length, 1);
});

test("the separator comes from the first lines together", () => {
  assert.deepEqual(readText("My clients\nClient;Price\nBloom;1.200,50\nFern;900,50")[2], ["Bloom", "1.200,50"]);
  assert.deepEqual(readText("Client, name;Price, net\nBloom;1200\nFern;900")[1], ["Bloom", "1200"]);
  assert.deepEqual(readText("Clients; 2027\nClient,Price\nBloom,5\nFern,6")[2], ["Bloom", "5"]);
  assert.deepEqual(readText("Bloom"), [["Bloom"]]);
});
