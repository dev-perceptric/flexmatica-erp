import assert from "node:assert/strict";
import { test } from "node:test";
import { answerUrl, clientOf, readRequest } from "../src/lib/connectRequest.ts";
import { canTakePayments, COUNTRIES, guessCountry, noPayments } from "../src/lib/countries.ts";

const US = "https://app.example.test";
const ID = "https://chatgpt.com/oauth/client.json", BACK = "https://chatgpt.com/connector_platform_oauth_redirect";
const CLAUDE = "https://claude.ai/oauth/mcp-oauth-client-metadata", HOME = "https://claude.ai/api/mcp/auth_callback";
const good = { client_id: ID, redirect_uri: BACK, response_type: "code", code_challenge: "a".repeat(43), code_challenge_method: "S256", state: "s 1&x", resource: `${US}/mcp` };

test("only ChatGPT and Claude can ask, and the answer only goes to its own address", () => {
  assert.equal(clientOf(ID, BACK)?.name, "ChatGPT");
  assert.ok(clientOf("https://chatgpt.com/oauth/abc_1/client.json", "https://chatgpt.com/connector/oauth/abc_1"));
  assert.deepEqual(clientOf(CLAUDE, HOME), { client: "claude", name: "Claude" });
  for (const [id, back] of [
    [CLAUDE, BACK], [ID, HOME], [CLAUDE, `${HOME}?a=1`], [CLAUDE, "https://claude.ai.evil.test/api/mcp/auth_callback"], [`${CLAUDE}/x`, HOME], ["https://claude.ai/oauth/claude-code-client-metadata", HOME],
    [ID, "https://evil.test/x"], [ID, `${BACK}/../x`], [ID, `${BACK}?a=1`], [ID, BACK.replace("https", "http")], [ID, "https://chatgpt.com.evil.test/connector_platform_oauth_redirect"],
    ["https://evil.test/oauth/client.json", BACK], ["https://chatgpt.com.evil.test/oauth/client.json", BACK], ["https://chatgpt.com/oauth/a/b/client.json", BACK], [`${ID}?x`, BACK],
    ["https://chatgpt.com/oauth/abc/client.json", "https://chatgpt.com/connector/oauth/other"], ["", ""],
  ]) {
    assert.equal(clientOf(id!, back!), null, `${id} ${back}`);
    assert.deepEqual(readRequest(US, { ...good, client_id: id, redirect_uri: back }), { ok: false, back: null }, "nobody is sent there");
  }
});

test("a bad request goes back with the reason, the state and who answered", () => {
  const error = (more: object) => { const r = readRequest(US, { ...good, ...more }); assert.ok(!r.ok && r.back); const u = new URL(r.back); assert.equal(u.origin + u.pathname, BACK); assert.equal(u.searchParams.get("state"), "s 1&x"); assert.equal(u.searchParams.get("iss"), US); return u.searchParams.get("error"); };
  assert.equal(error({ response_type: "token" }), "unsupported_response_type");
  assert.equal(error({ code_challenge_method: "plain" }), "invalid_request");
  assert.equal(error({ code_challenge: undefined }), "invalid_request");
  assert.equal(error({ code_challenge: ["a", "b"] }), "invalid_request");
  assert.equal(error({ resource: "https://other.test/mcp" }), "invalid_target");
  const r = readRequest(US, good);
  assert.ok(r.ok && new URL(r.no).searchParams.get("error") === "access_denied");
  assert.equal(new URL(answerUrl(US, BACK, "", { code: "c" })).searchParams.has("state"), false);
});

test("countries: names, where payments work, and the one for a time zone", () => {
  assert.equal(COUNTRIES.length, 244);
  assert.equal(new Set(COUNTRIES.map((c) => c.value)).size, 244);
  assert.ok(COUNTRIES.every((c) => c.label !== c.value && /^[A-Z]{2}$/.test(c.value)));
  assert.equal(COUNTRIES.filter((c) => canTakePayments(c.value)).length, 44);
  assert.ok(canTakePayments("GB") && !canTakePayments("VN") && !canTakePayments("IN") && !canTakePayments(""));
  assert.match(noPayments("VN"), /not available in Vietnam$/);
  assert.equal(noPayments("US") + noPayments(""), "");
  assert.deepEqual(["Europe/London", "America/Chicago", "Asia/Ho_Chi_Minh", "Asia/Saigon", "Asia/Kolkata", "Mars/Base"].map(guessCountry), ["GB", "US", "VN", "VN", "IN", ""]);
});
