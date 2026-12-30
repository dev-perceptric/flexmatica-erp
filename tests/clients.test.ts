import assert from "node:assert/strict";
import { test } from "node:test";
import { isAutomatic, isOpen, newWords, plainOf, projectKey, readFrom } from "../src/lib/clients.ts";
import { letter, type Mail } from "../src/lib/emails.ts";

test("an address is read from an email's From", () => {
  assert.deepEqual(readFrom('"Rosa Diaz" <Rosa@Client.com>'), { name: "Rosa Diaz", email: "rosa@client.com" });
  assert.deepEqual(readFrom("rosa@client.com"), { name: "", email: "rosa@client.com" });
  assert.equal(readFrom("Rosa"), null);
});
test("only a project's own address at our domain counts", () => {
  const key = "abcdefgh12345678";
  assert.equal(projectKey(["someone@else.com", `Requests <${key}@requests.test>`], "requests.test"), key);
  assert.equal(projectKey([`${key}@evil.test`], "requests.test"), null);
  assert.equal(projectKey(["hello@requests.test"], "requests.test"), null);
  assert.equal(projectKey(undefined, "requests.test"), null);
});
test("a machine's answer is left out", () => {
  assert.ok(isAutomatic({ "Auto-Submitted": "auto-replied" }, "a@b.co"));
  assert.ok(isAutomatic({ Precedence: "bulk" }, "a@b.co"));
  assert.ok(isAutomatic(null, "mailer-daemon@b.co"));
  assert.ok(!isAutomatic({ "auto-submitted": "no" }, "a@b.co"));
});
test("the email quoted below isn't part of the request", () => {
  assert.equal(newWords("Please change the logo.\n\nOn Mon, Jan 4, 2027 at 9:00 AM Ana <a@b.co> wrote:\n> Hi"), "Please change the logo.");
  assert.equal(newWords("Two lines\r\nof text"), "Two lines\nof text");
  assert.equal(newWords("> only a quote"), "> only a quote");
  assert.equal(plainOf("<style>p{}</style><p>Hi &amp; bye</p><p>Next&nbsp;line</p>"), "Hi & bye\nNext line");
});
test("a request put off comes back on its day", () => {
  assert.deepEqual([isOpen({ state: "waiting", later_on: "2027-01-02" }, "2027-01-01"), isOpen({ state: "waiting", later_on: "2027-01-02" }, "2027-01-02"), isOpen({ state: "declined", later_on: null }, "2027-01-02")], [false, true, false]);
});
test("the answer to a request says what happened and leads to the client's page", () => {
  const m = (data: object, kind = "request_answered") => ({ id: "1", kind, to: "r@c.co", name: "Rosa", reply: null, data, tries: 0, made: new Date().toISOString(), workspace: "w", agency: "Acme", logo: null, company: null, client: null, quote: null, bill: null, meeting: null }) as Mail;
  const no = letter(m({ project: "Site", title: "Logo", answer: "declined", reason: "Not in scope", token: "tok" }), {}, "https://app")!;
  assert.match(JSON.stringify(no), /Not in scope/);
  assert.equal(no.button?.href, "https://app/c/tok");
  assert.equal(letter(m({ project: "Site", title: "Logo", answer: "accepted" }), {}, "https://app")!.button, undefined);
  assert.equal(letter(m({ project: "Site", token: "k" }, "guest_invite"), {}, "https://app")!.button?.href, "https://app/guest/k");
  assert.equal(letter(m({ project: "Site", project_id: "p", title: "Logo", text: "", by: "Rosa" }, "team_request"), {}, "https://app")!.button?.href, "https://app/projects/p/requests");
});

test("what's forwarded is part of the request, and odd formatting is read fast", () => {
  const mail = "Please do this\n\n---------- Forwarded message ---------\nFrom: Rosa\nThe blue one";
  assert.equal(newWords(mail), mail);
  assert.equal(plainOf("<head><title>x</title></head><STYLE>a{}</STYLE><p>Hello</p><script>1</script>"), "Hello");
  const from = Date.now();
  plainOf("<".repeat(300_000)); plainOf("<style".repeat(50_000)); plainOf("<style></style>".repeat(20_000));
  assert.ok(Date.now() - from < 1000);
});
