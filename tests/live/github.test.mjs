// Pull requests from GitHub, signed like the real ones: who gets in, which tasks they show on, and what they move.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { ana, api, APP, ben, person, rpc, ws } from "./kit.mjs";

const good = (r) => (assert.ok(r.ok, JSON.stringify(r.data)), r.data);
const max = await person("max");
good(await rpc(max, "invite_accept", { p_token: good(await rpc(ana, "invite_create", { p_ws: ws, p_email: max.email, p_role: "member" })) }));
const make = async (name, more = {}) => { const id = good(await rpc(ana, "project_create", { p_ws: ws, p_name: name })); if (Object.keys(more).length) good(await api(ana, "PATCH", `projects?id=eq.${id}&select=id`, more)); return { id, key: good(await api(ana, "GET", `projects?id=eq.${id}&select=key`))[0].key, states: good(await api(ana, "GET", `project_states?project_id=eq.${id}&select=id,name,kind&order=position`)) }; };
const web = await make("Website", { parts: ["rules"] }), secret = await make("Secret plans", { private: true });
const add = async (title, p = web) => { const t = good(await api(ana, "POST", "tasks?select=id,number,state_id", { workspace_id: ws, project_id: p.id, title }))[0]; return { ...t, code: `${p.key}-${t.number}` }; };
const doing = web.states.find((s) => s.kind === "doing"), done = web.states.find((s) => s.kind === "done");
for (const [trigger, s] of [["pull_opened", doing], ["pull_merged", done]]) good(await api(ana, "POST", "task_rules?select=id", { workspace_id: ws, project_id: web.id, name: `On ${trigger}`, trigger, actions: [{ do: "state", to: s.id }] }));
let door = good(await rpc(ana, "github_on", { p_ws: ws }));
let clock = Date.parse("2026-12-31T10:00:00Z"), n = 0;
const at = () => new Date((clock += 60_000)).toISOString();
const pull = (more = {}) => ({ number: ++n, title: "", body: "", html_url: `https://github.com/acme/site/pull/${n}`, state: "open", draft: false, merged: false, updated_at: at(), user: { login: "max" }, head: { ref: "x", repo: { id: 7 } }, base: { repo: { id: 7 } }, ...more });
async function hear(p, { to = door, event = "pull_request", form = false, sign, repo = {} } = {}) {
  const json = JSON.stringify({ action: "edited", pull_request: p, repository: { id: 7, full_name: "acme/site", private: false, ...repo } }), body = form ? new URLSearchParams({ payload: json }).toString() : json;
  return (await fetch(`${APP}/api/github/${to.id}`, { method: "POST", headers: { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json", "X-GitHub-Event": event, "X-Hub-Signature-256": sign ?? `sha256=${createHmac("sha256", to.secret).update(body).digest("hex")}` }, body })).status;
}
const state = async (t) => good(await api(ana, "GET", `tasks?id=eq.${t.id}&select=state_id`))[0].state_id;
const on = async (t, who = ana) => good(await api(who, "GET", `pull_tasks?task_id=eq.${t.id}&select=pulls(title,state,number)`)).map((x) => x.pulls);
const runs = async (t) => good(await api(ana, "GET", `rule_runs?task_id=eq.${t.id}&select=problem`)).length;

test("only signed news gets in", async () => {
  const t = await add("Guarded"), p = pull({ title: t.code });
  assert.equal(await hear(p, { sign: `sha256=${"0".repeat(64)}` }), 401);
  assert.equal(await hear(p, { sign: "" }), 401);
  assert.equal(await hear(p, { to: { ...door, id: crypto.randomUUID() } }), 401);
  assert.equal(await hear(p, { to: { ...door, id: "nonsense" } }), 401);
  assert.deepEqual(await on(t), []);
  assert.equal(good(await api(max, "GET", "github?select=heard_at"))[0].heard_at, null);
  assert.equal(await hear(p, { event: "ping" }), 204);
  assert.ok(good(await api(max, "GET", "github?select=heard_at"))[0].heard_at);
  assert.deepEqual(await on(t), [], "a hello isn't a pull request");
});

test("one shows on its task and moves it when it opens and merges, once", async () => {
  const t = await add("Home page"), p = pull({ title: `${t.code}: New home page`, draft: true });
  assert.equal(await hear(p), 204);
  assert.deepEqual(await on(t, max), [{ title: p.title, state: "draft", number: p.number }]);
  assert.equal(await state(t), t.state_id, "a draft moves nothing");
  const ready = { ...p, draft: false, updated_at: at() };
  assert.equal(await hear(ready, { form: true }), 204);
  assert.equal(await state(t), doing.id);
  // Someone puts it elsewhere. The same news again, or a new title, leaves it there.
  good(await api(max, "PATCH", `tasks?id=eq.${t.id}&select=id`, { state_id: t.state_id }));
  await Promise.all([hear(ready), hear(ready), hear({ ...ready, title: `${t.code}: Better`, updated_at: at() })]);
  assert.deepEqual([await state(t), await runs(t)], [t.state_id, 1]);
  const late = at();
  await hear({ ...ready, state: "closed", merged: true, updated_at: at() });
  assert.equal(await state(t), done.id);
  await hear({ ...ready, updated_at: late });
  assert.deepEqual((await on(t)).map((x) => x.state), ["merged"], "older news that comes late changes nothing");
  const said = good(await api(ana, "GET", `task_events?task_id=eq.${t.id}&field=eq.state&select=by_rule&order=id`)).map((e) => e.by_rule);
  assert.deepEqual(said, ["On pull_opened", null, "On pull_merged"]);
});

test("the text shows it, and moves it only where it closes the task", async () => {
  const [a, b, c] = [await add("Seen"), await add("Closed"), await add("Branch")];
  const p = pull({ title: "Tidy up", body: `See ${a.code}. Closes ${b.code}`, head: { ref: `max/${c.code.toLowerCase()}-tidy`, repo: { id: 7 } } });
  await hear(p);
  assert.deepEqual([(await on(a)).length, (await on(b)).length, (await on(c)).length], [1, 1, 1]);
  assert.deepEqual([await state(a), await state(b), await state(c)], [a.state_id, doing.id, doing.id]);
  // A code that's taken out goes from the task, and one that's added later still counts.
  await hear({ ...p, body: "", title: `Tidy up ${a.code}`, updated_at: at() });
  assert.deepEqual([(await on(a)).length, (await on(b)).length], [1, 0]);
  assert.equal(await state(a), doing.id);
});

test("strangers, other agencies and private projects", async () => {
  const t = await add("Public"), h = await add("Buy a rival", secret);
  const outside = pull({ title: t.code, head: { ref: "x", repo: { id: 99 } } });
  assert.equal(await hear(outside), 204);
  assert.deepEqual([await on(t), await state(t)], [[], t.state_id]);
  await hear({ ...outside, merged: true, state: "closed", updated_at: at() });
  assert.equal(await state(t), done.id);
  await hear(pull({ title: h.code }));
  assert.deepEqual([(await on(h)).length, await on(h, max)], [1, []]);
  assert.equal(good(await api(max, "GET", `pulls?title=eq.${h.code}&select=id`)).length, 0);
  // Ben's agency can't reach a task here by its code.
  const his = good(await api(ben, "GET", "workspaces?select=id"))[0].id, d = good(await rpc(ben, "github_on", { p_ws: his })), fresh = await add("Theirs");
  assert.equal(await hear(pull({ title: fresh.code }), { to: d }), 204);
  assert.deepEqual(await on(fresh), []);
  assert.equal(good(await api(ben, "GET", "pulls?select=id")).length, 0);
});

test("a project without automations only shows it, and one without a task isn't kept", async () => {
  const plain = await make("Plain"), t = await add("Quiet", plain);
  await hear(pull({ title: t.code }));
  assert.deepEqual([(await on(t)).length, await state(t)], [1, t.state_id]);
  assert.equal(await hear(pull({ title: "Nothing here NOPE-1" })), 204);
  assert.equal(good(await api(ana, "GET", "pulls?title=like.Nothing*&select=id")).length, 0);
});

test("owners and admins connect it, a new secret ends the old one, and disconnecting keeps what's there", async () => {
  for (const who of [max, ben]) for (const fn of ["github_on", "github_off"]) assert.equal((await rpc(who, fn, { p_ws: ws })).ok, false);
  for (const [fn, body] of [["github_secret", { p_id: door.id }], ["github_heard", { p_id: door.id, p: null }]]) assert.equal((await rpc(ana, fn, body)).ok, false);
  assert.equal((await api(ana, "GET", "github?select=secret")).ok, false);
  assert.deepEqual(good(await rpc(ana, "github_on", { p_ws: ws })), door, "asking again shows the same");
  const old = door;
  door = good(await rpc(ana, "github_on", { p_ws: ws, p_new: true }));
  assert.equal(door.id, old.id);
  const t = await add("After");
  assert.equal(await hear(pull({ title: t.code }), { to: old }), 401);
  assert.equal(await hear(pull({ title: t.code })), 204);
  good(await rpc(ana, "github_off", { p_ws: ws }));
  assert.equal(await hear(pull({ title: t.code })), 401);
  assert.equal((await on(t)).length, 1);
});
