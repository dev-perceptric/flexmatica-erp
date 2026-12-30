import assert from "node:assert/strict";
import { test } from "node:test";
import { slackReady } from "../src/lib/composio.ts";
import { eventBody, EVENTS, hostOf, pathOf, sampleOf, slackLine, slackMessages, slackSafe, type AppEvent, type EventType } from "../src/lib/events.ts";

const now = new Date("2027-01-05T10:00:00Z");
const event = (type: EventType, more: object = {}, e: Partial<AppEvent> = {}): AppEvent => ({ id: "e1", type, at: now.toISOString(), path: "/quotes/q1", test: false, ...e, data: { ...sampleOf(type, now), ...more } });

test("every event has a sample, a line for Slack and a page", () => {
  for (const { value } of EVENTS) {
    const { text, open } = slackLine(event(value));
    assert.match(text, /\*Example Client\*/, value);
    assert.match(open, /^Open /);
    assert.ok(!/undefined|null|NaN/.test(text), text);
  }
  assert.equal(slackLine(event("quote.signed")).text, "*Example Client* signed quote 104: $1,800.00 monthly, $500.00 one-time");
  assert.equal(slackLine(event("payment.received")).text, "*Example Client* paid $1,800.00 for invoice 1042");
  assert.equal(slackLine(event("payment.failed", { reason: null })).text, "Payment of $1,800.00 from *Example Client* for invoice 1042 failed");
  assert.equal(slackLine(event("agreement.ending")).text, "Agreement with *Example Client* ends on Feb 4, 2027");
});

test("what a client typed can't mention a channel, make a link or break the line", () => {
  assert.equal(slackSafe("<!channel> *A* & <https://x.test|B>\nC"), "&lt;!channel&gt;  A  &amp; &lt;https://x.test|B&gt; C");
  const { text } = slackLine(event("quote.declined", { reason: "Too much <!here>\n>no" }));
  assert.equal(text, "*Example Client* declined quote 104\n>Too much &lt;!here&gt; &gt;no");
});

test("a list of clients brought in at once is one message", () => {
  const of = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i, event: event("client.added", { client: { ...sampleOf("client.added", now).client, name: `C${i}` } }, { path: `/clients/${i}` }) }));
  const few = slackMessages(of(3), "https://app.test");
  assert.deepEqual([few.length, few[0]!.url], [3, "https://app.test/clients/0"]);
  const many = slackMessages([...of(40), { id: 99, event: event("quote.signed") }], "https://app.test");
  assert.deepEqual(many.map((m) => [m.of.length, m.url]), [[40, "https://app.test/clients"], [1, "https://app.test/quotes/q1"]]);
  assert.equal(many[0]!.text, "40 clients added: *C0*, *C1*, *C2* and 37 more");
});

test("the body is the same at every try, and names no page for a sample", () => {
  const e = event("quote.signed");
  assert.equal(eventBody(e, "https://app.test"), eventBody(e, "https://app.test"));
  assert.deepEqual(Object.keys(JSON.parse(eventBody(e, "https://app.test"))), ["id", "type", "timestamp", "test", "url", "data"]);
  assert.equal(JSON.parse(eventBody(event("quote.signed", {}, { path: "", test: true }), "https://app.test")).url, null);
});

test("an address is shown without what may be a key", () => {
  assert.equal(hostOf("https://hooks.zapier.com/hooks/catch/123/secret/"), "hooks.zapier.com");
  assert.equal(pathOf("https://hooks.zapier.com/hooks/catch/123/secret/"), "/hooks/catch/123/secret");
  assert.equal(pathOf("https://hooks.zapier.com/hooks/catch/18244/b0xq2abcdef/"), "/hooks/catc…abcdef");
  assert.equal(slackReady({ env: {} }), false);
  assert.equal(slackReady({ env: { COMPOSIO_API_KEY: "k" } }), true);
});

test("a project's own events read as one line, and many at once are one message", () => {
  const about = { project: { id: "p1", name: "Website" }, task: { id: "t1", code: "WEB-4", title: "Home <page>" }, by: "Ana" };
  const line = (type: Parameters<typeof event>[0], data = {}) => slackLine(event(type, { ...about, ...data })).text;
  assert.equal(line("task.created"), "Ana added *WEB-4 Home &lt;page&gt;*");
  assert.equal(line("task.moved", { now: "Review" }), "Ana moved *WEB-4 Home &lt;page&gt;* to Review");
  assert.equal(line("task.commented", { text: "Looks good\n<!here>" }), "Ana commented on *WEB-4 Home &lt;page&gt;*\n>Looks good &lt;!here&gt;");
  assert.equal(line("task.request", { request: { id: "r1", title: "A new menu" } }), "New request from Ana: *A new menu*");
  const many = slackMessages(Array.from({ length: 8 }, (_, i) => ({ id: i, event: event("task.created", about, { path: `/tasks/${i}` }) })), "https://app.test");
  assert.deepEqual(many.map((m) => [m.of.length, m.text, m.url]), [[8, "8 tasks added in *Website*", "https://app.test/projects/p1"]]);
});
