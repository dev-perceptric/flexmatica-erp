import assert from "node:assert/strict";
import { test } from "node:test";
import { check, checkAll, condWords, copyForm, holds, keep, newField, newForm, newStep, OTHER, problems, readForm, readSource, safeUrl, slugOf, sourceWords, walk, whoIs, without, type Form } from "../src/lib/forms/schema.ts";
import { LEAD, QUESTIONNAIRE, TEMPLATES } from "../src/lib/forms/templates.ts";

const by = (f: Form, label: string) => f.steps.flatMap((s) => s.fields).find((x) => x.label === label)!;
const opt = (f: Form, label: string, o: string) => by(f, label).options.find((x) => x.label === o)!.id;

test("every template can be published, and reads back as it was written", () => {
  for (const t of TEMPLATES) {
    const f = t.form();
    assert.deepEqual(problems(f, t.kind), [], t.name);
    assert.deepEqual(readForm(JSON.parse(JSON.stringify(f))), f, t.name);
  }
  assert.notEqual(LEAD.form().steps[0]!.fields[0]!.id, LEAD.form().steps[0]!.fields[0]!.id, "two uses never share ids");
});

test("a question shows only when an earlier answer calls for it, and a hidden answer never counts", () => {
  const f = QUESTIONNAIRE.form();
  const [area, places] = [by(f, "Service area"), by(f, "Target locations")];
  const local = { [area.id]: opt(f, "Service area", "Local"), [places.id]: "Austin" };
  assert.ok(walk(f, local).shown.has(places.id));
  const national = { ...local, [area.id]: opt(f, "Service area", "National") };
  assert.ok(!walk(f, national).shown.has(places.id));
  const r = checkAll(f, national, 1);
  assert.ok(!(places.id in r.values) && !(places.id in r.errors), "neither kept nor asked for");
  assert.equal(checkAll(f, { [area.id]: opt(f, "Service area", "Local") }, 1).errors[places.id], "Answer required");
});

test("hidden in a chain: what a hidden question says decides nothing", () => {
  const [a, b, c] = [newField("checkbox", { label: "a" }), newField("text", { label: "b" }), newField("text", { label: "c", required: true })];
  b.show = { field: a.id, op: "filled", values: [] };
  c.show = { field: b.id, op: "filled", values: [] };
  const f = newForm({ steps: [newStep([a, b, c])] });
  assert.deepEqual([...walk(f, { [b.id]: "left over" }).shown], [a.id]);
  assert.deepEqual([...walk(f, { [a.id]: true, [b.id]: "yes" }).shown], [a.id, b.id, c.id]);
});

test("pages: rules skip ahead or end early, never back, and an empty page is passed over", () => {
  const go = newField("choice", { label: "Budget", options: [{ id: "low", label: "Low" }, { id: "high", label: "High" }, { id: "mid", label: "Mid" }] });
  const pages = [newStep([go]), newStep([newField("text", { label: "Second", required: true })]), newStep([newField("text", { label: "Third", show: { field: go.id, op: "is", values: ["high"] } })]), newStep([newField("text", { label: "Fourth" })])];
  pages[0]!.jumps = [{ id: "a", when: { field: go.id, op: "is", values: ["low"] }, to: "end" }, { id: "b", when: { field: go.id, op: "is", values: ["high"] }, to: pages[2]!.id }];
  const f = newForm({ steps: pages });
  assert.deepEqual(walk(f, { [go.id]: "low" }).path, [0]);
  assert.deepEqual(walk(f, { [go.id]: "high" }).path, [0, 2, 3]);
  assert.deepEqual(walk(f, { [go.id]: "mid" }).path, [0, 1, 3]);
  assert.deepEqual(checkAll(f, { [go.id]: "low" }).errors, {}, "a page they never reach isn't required");
  pages[2]!.jumps = [{ id: "c", when: { field: go.id, op: "filled", values: [] }, to: pages[0]!.id }];
  assert.deepEqual(walk(f, { [go.id]: "high" }).path, [0, 2, 3], "a rule that points back is ignored, so it always ends");
  assert.ok(problems(f, "client").some((p) => p.text === "Rule of page 3 is incomplete"));
});

test("answers are checked by type", () => {
  const f = (type: Parameters<typeof newField>[0], more = {}) => newField(type, { label: "x", ...more });
  assert.deepEqual(check(f("email"), " Ana@Example.COM "), { value: "ana@example.com" });
  assert.ok(check(f("email"), "ana@nowhere").error);
  assert.deepEqual(check(f("url"), "acme.com"), { value: "acme.com" });
  for (const bad of ["javascript:alert(1)", "acme", "a b.com", "https://user:pass@acme.com"]) assert.ok(check(f("url"), bad).error, bad);
  assert.ok(check(f("phone"), "call me").error);
  assert.deepEqual(check(f("number", { min: 1, max: 9 }), "12").error, "Up to 9 allowed");
  assert.deepEqual(check(f("number", { min: 1, max: 9 }), "1,2"), { value: "1.2" }, "a comma before one digit is a decimal");
  assert.deepEqual(check(f("number"), "1,200"), { value: "1200" });
  assert.ok(check(f("date"), "2026-02-31x").error);
  assert.ok(check(f("rating"), "6").error);
  assert.deepEqual(check(f("checkbox", { required: true }), false), { error: "Confirmation required" });
  assert.deepEqual(check(f("file"), ["../../etc/passwd", 4]), {}, "only an upload's id is a file");
  const c = f("choice", { options: [{ id: "a", label: "A" }] });
  assert.ok(check(c, "z").error);
  assert.ok(check(c, `${OTHER}mine`).error, "no Other unless it's offered");
  assert.deepEqual(check({ ...c, other: true }, `${OTHER}mine`), { value: "other:mine" });
  assert.deepEqual(check(f("text"), { a: 1 }), {}, "an object isn't an answer");
});

test("Other counts as picked, whatever was typed", () => {
  assert.ok(holds({ field: "x", op: "is", values: ["other"] }, `${OTHER}Podcasts`));
  assert.ok(!holds({ field: "x", op: "is_not", values: ["other"] }, ["a", `${OTHER}Podcasts`]));
});

test("who sent it, and what's kept, in the words they saw", () => {
  const f = LEAD.form();
  const a = { [by(f, "Full name").id]: "Maya Ito", [by(f, "Work email").id]: "Maya@Harbor.test", [by(f, "Website").id]: "harbor.test", [by(f, "Services of interest").id]: [opt(f, "Services of interest", "SEO"), `${OTHER}Podcasts`], [by(f, "Monthly budget").id]: opt(f, "Monthly budget", "Over $10,000") };
  const { values, errors } = checkAll(f, a);
  assert.deepEqual(errors, {});
  assert.deepEqual(whoIs(f, values), { name: "Maya Ito", email: "maya@harbor.test", website: "harbor.test" });
  assert.deepEqual(keep(f, values).map((k) => k.value), ["Maya Ito", "maya@harbor.test", "harbor.test", ["SEO", "Podcasts"], "Over $10,000"]);
});

test("a deleted question takes its conditions with it, and a copy keeps them pointed right", () => {
  const f = QUESTIONNAIRE.form();
  const gone = without(f, by(f, "Service area").id);
  assert.equal(by(gone, "Target locations").show, null);
  assert.deepEqual(problems(gone, "client"), []);
  const c = copyForm(f);
  assert.equal(condWords(c, by(c, "Target locations").show!), "Service area is Local or International");
  assert.deepEqual(problems(c, "client"), []);
});

test("unfinished forms say what's missing", () => {
  const f = newForm({ steps: [newStep([newField("choice", { label: "Plan", options: [{ id: "a", label: "One" }] }), newField("text", { show: { field: "later", op: "is", values: [] } })])], after: { kind: "redirect", title: "", text: "", url: "javascript:alert(1)", meeting: "" } });
  assert.deepEqual(problems(f, "lead").map((p) => p.text), ["Required email question missing", "“Plan” requires at least two choices", "Question without text", "Display condition of “Untitled question” is incomplete", "Web address of the redirect required"]);
  assert.deepEqual(problems(newForm(), "lead").map((p) => p.text), ["At least one question required"]);
});

test("anything saved reads as a form", () => {
  for (const raw of [null, 5, [], { steps: "no" }, { steps: [null, { fields: [{ type: "script", id: "a" }, { type: "text" }, { type: "text", id: "ok", options: 4, show: { op: "is" } }] }] }]) {
    const f = readForm(raw);
    assert.ok(f.steps.length >= 1);
    walk(f, {});
  }
});

test("addresses and sources", () => {
  assert.equal(safeUrl("acme.com/thanks"), "https://acme.com/thanks");
  for (const bad of ["http://acme.com", "javascript:alert(1)", "data:text/html,x", "https://a:b@acme.com", "nowhere"]) assert.equal(safeUrl(bad), null, bad);
  assert.equal(slugOf("Agência São Paulo & Co.", "Lead form"), "agencia-sao-paulo-co-lead-form");
  const s = readSource({ page: "https://bright.test/contact?email=ana@x.test", referrer: "https://www.google.com/search?q=x", way: "popup", utm_source: "newsletter", other: "x" });
  assert.deepEqual(s, { page: "https://bright.test/contact", referrer: "https://www.google.com/search", way: "popup", utm_source: "newsletter" });
  assert.equal(sourceWords(s), "newsletter");
  assert.equal(sourceWords({ way: "website", page: "https://bright.test/a", referrer: "https://bright.test/b" }), "Website");
  assert.equal(sourceWords({ way: "link", referrer: "https://www.google.com/" }), "google.com");
});

test("a number reads the same in a condition and in its own answer", () => {
  const budget = newField("number", { label: "Budget", required: true });
  const more = newField("text", { label: "Goal", required: true, show: { field: budget.id, op: "gt", values: ["1,000"] } });
  const f = newForm({ steps: [newStep([budget, more])] });
  for (const typed of ["1500", "1,500", "1 500", "$1,500"]) assert.equal(checkAll(f, { [budget.id]: typed }).errors[more.id], "Answer required", typed);
  assert.deepEqual(checkAll(f, { [budget.id]: "900,50" }), { values: { [budget.id]: "900.5" }, errors: {} });
  for (const [typed, n] of [["1,5", "1.5"], ["0,75", "0.75"], ["1.500,50", "1500.5"], ["1,234,567", "1234567"]] as const) assert.equal(check(budget, typed).value, n, typed);
  for (const typed of ["1,2,3", "ten", "12abc"]) assert.equal(check(budget, typed).error, "Number required", typed);
});

test("a lead form says which way gets past the email question", () => {
  const ask = newField("choice", { label: "Are you a client?", required: true, options: [{ id: "y", label: "Yes" }, { id: "n", label: "No" }] });
  const email = (more = {}) => newField("email", { label: "Email", required: true, ...more });
  const soft = (f: Form) => problems(f, "lead").map((p) => [p.text.split(".")[0], p.soft]);
  const hidden = newForm({ steps: [newStep([ask, email({ show: { field: ask.id, op: "is", values: ["n"] } })])] });
  assert.deepEqual(soft(hidden), [["“Email” is hidden for some visitors", true]]);
  const rule = (to: string) => [{ id: "r", when: { field: ask.id, op: "is" as const, values: ["y"] }, to }];
  const last = newStep([newField("text", { label: "Anything else" })]);
  const early = newForm({ steps: [{ ...newStep([ask]), jumps: rule("end") }, newStep([email()])] });
  assert.deepEqual(soft(early), [["Rule of page 1 can skip the email question", true]]);
  const past = newForm({ steps: [{ ...newStep([ask]), jumps: rule(last.id) }, newStep([email()]), last] });
  assert.deepEqual(soft(past), [["Rule of page 1 can skip the email question", true]]);
  // Asked first, or skipped once and asked later: nobody gets through without it.
  assert.deepEqual(soft(newForm({ steps: [{ ...newStep([email(), ask]), jumps: rule("end") }, last] })), []);
  assert.deepEqual(soft(newForm({ steps: [{ ...newStep([ask]), jumps: rule(last.id) }, newStep([email()]), { ...last, fields: [...last.fields, email()] }] })), []);
  assert.deepEqual(problems(hidden, "client"), [], "a client is known already");
});
