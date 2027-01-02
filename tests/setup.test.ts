import assert from "node:assert/strict";
import { test } from "node:test";
import { after, before, firstRows, guessAgency, guessCurrency, guessEvery, parseEmails, readProfile, readSetup, rowProblem, STARTERS, stepsFor, titleOf } from "../src/lib/setup.ts";
import { readSite } from "../src/lib/brandSite.ts";

test("the steps, with and without Stripe", () => {
  assert.deepEqual(stepsFor(false), ["role", "size", "agency", "brand", "services", "availability", "team"]);
  assert.ok(!stepsFor(true, "1").includes("team"), "nobody to invite");
  assert.ok(stepsFor(true, "2-5").includes("team"));
  const all = stepsFor(true);
  assert.equal(after("services", all), "payments");
  assert.equal(after("team", all), "done");
  assert.equal(before("role", all), null);
  assert.equal(readSetup(null), null);
  assert.deepEqual(readSetup({ step: "gone", services: ["SEO", 4] }), { step: "role", services: ["SEO"] });
});

test("the owner's answers", () => {
  assert.deepEqual(readProfile({ role: "cmo", team: "2-5", clients: "lots", more: 1 }), { role: "cmo", team: "2-5" });
  for (const nothing of [null, "cmo", 4, []]) assert.deepEqual(readProfile(nothing), {});
  assert.equal(titleOf({ role: "cmo" }), "CMO");
  assert.equal(titleOf({ role: "other" }), "");
});

test("guesses from the email and the time zone", () => {
  assert.deepEqual(guessAgency("ana@mail.bright-search.co.uk"), { name: "Bright Search", site: "bright-search.co.uk" });
  for (const e of ["ana@gmail.com", "ana@yahoo.co.uk", "nothing", ""]) assert.deepEqual(guessAgency(e), { name: "", site: "" });
  assert.deepEqual(["Europe/London", "Europe/Berlin", "America/Toronto", "America/New_York", "Asia/Ho_Chi_Minh"].map(guessCurrency), ["GBP", "EUR", "CAD", "USD", "USD"]);
  assert.deepEqual(["SEO audit", "Website design", "Local SEO", "Link building", "Rebuilding trust"].map(guessEvery), ["once", "once", "month", "month", "month"]);
});

test("service rows", () => {
  const rows = firstRows([{ id: "1", name: "Local SEO", every: "month", price: 900 }], ["local seo", "SEO audit"]);
  assert.deepEqual(rows.map((r) => [r.id, r.name, r.on, r.every, r.price]), [["1", "Local SEO", true, "month", 900], [undefined, "SEO audit", false, "once", 0]]);
  assert.deepEqual(firstRows([], []).map((r) => r.name), STARTERS.full);
  assert.deepEqual(firstRows([], [], "web").map((r) => [r.name, r.every])[0], ["Website design", "once"]);
  assert.equal(rowProblem(rows), null, "a row that isn't picked can be empty");
  rows[1]!.on = true;
  assert.deepEqual(rowProblem(rows), { key: "new-0", need: "price" });
});

test("services on a website that aren't services are left out", () => {
  const page = (body: string) => readSite(`<html><body>${body}</body></html>`, "https://acme.test/").services;
  assert.deepEqual(page('<a href="/services/seo/">Learn more</a><a href="/services/ppc"><h3>PPC</h3><p>Ads that pay.</p></a><a href="https://other.test/services/x">Their thing</a><a href="/services/web-design#top">Web design</a>'), ["PPC", "Web design"]);
  assert.deepEqual(page("<div><h2>Our clients</h2><h3>Acme Logistics</h3></div>"), []);
  assert.deepEqual(page('<div class="svc"><h2>Our services</h2><h3>1. SEO</h3><h3>Call 555 123 4567</h3><h3>Digital PR.</h3></div>'), ["SEO", "Digital PR"]);
});

test("typed invitations", () => {
  assert.deepEqual(parseEmails("Sam@acme.com, <lee@acme.com>\nana@acme.com sam@acme.com bob@", "ana@acme.com"), { good: ["sam@acme.com", "lee@acme.com"], bad: ["bob@"] });
});
