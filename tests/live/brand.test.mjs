// The brand, on a real database and the running app: found on a pretend website, saved by an admin, seen by clients.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { serve } from "../../dev/fake-sites.mjs";
import { admin, ana, api, APP, ben, client, get, MONTH, person, post, rpc, ws } from "./kit.mjs";

const sites = await serve();
after(() => sites.close());
const look = (site, who = ana, w = ws) => post("/api/brand", { ws: w, site }, who);
const save = (brand, who = ana) => api(who, "PATCH", `workspaces?id=eq.${ws}`, { brand });

test("a website becomes a brand", async () => {
  const { status, data } = await look("https://bright.test/pricing?x=1");
  assert.equal(status, 200, JSON.stringify(data));
  assert.deepEqual([data.brand.site, data.brand.colors, data.brand.radius], ["bright.test", { primary: "#0f766e", accent: "#f59e0b" }, 24]);
  assert.deepEqual(data.services, ["Local SEO", "Technical SEO Audit", "Content marketing"]);
  assert.match(data.logo, /^data:image\/svg\+xml;base64,/);
  assert.match(Buffer.from(data.logo.split(",")[1], "base64").toString(), /width="960" height="175"/);
  assert.deepEqual((await get(`workspaces?id=eq.${ws}&select=brand`))[0].brand, {}, "nothing is saved yet");
  const night = (await look("night.test")).data;
  assert.equal(night.brand.colors.primary, "#7c3bed");
  assert.deepEqual(night.services, ["Link building", "Digital PR"]);
  assert.deepEqual([night.unsaid, data.unsaid], [[], []], "what a site doesn't say would be named here, and the agency's own stays");
  assert.deepEqual([night.missing, night.brand.fonts], [["Circular Std"], { heading: "Inter", body: "Inter" }]);
});

test("our own network stays out of reach", async () => {
  const before = sites.seen.length;
  for (const site of ["sneaky.test", "gone.test", "127.0.0.1", "http://127.0.0.1:53000", "localhost", "http://[::1]/", "169.254.169.254", "http://2130706433/", "user:pass@bright.test@127.0.0.1", "file:///etc/passwd", "bright", "", "   "]) {
    const { status, data } = await look(site);
    assert.equal(status, 409, site);
    assert.match(data.error, /could not be read|Please enter a website|Unknown request/, site);
  }
  assert.equal(sites.seen.length, before + 1, "only the one that sends us on was asked");
});

test("only its admins, and 20 times an hour", async () => {
  assert.equal((await look("bright.test", ben)).data.error, "Only an owner or admin can change the brand");
  assert.equal((await look("bright.test", null)).status, 409);
  const mia = await person("mia");
  await api(admin, "POST", "workspace_members", { workspace_id: ws, user_id: mia.id, role: "member" });
  assert.equal((await look("bright.test", mia)).data.error, "Only an owner or admin can change the brand");
  assert.equal((await save({ site: "x" }, mia)).data.length, 0);
  assert.equal((await api(ana, "PATCH", `workspaces?id=eq.${ws}`, { brand_looks: 0 })).status, 403);
  await api(admin, "PATCH", `workspaces?id=eq.${ws}`, { brand_looks: 20, brand_looked_at: new Date().toISOString() });
  assert.match((await look("bright.test")).data.error, /Too many brand lookups/);
  await api(admin, "PATCH", `workspaces?id=eq.${ws}`, { brand_looked_at: new Date(Date.now() - 3700e3).toISOString() });
  assert.equal((await look("bright.test")).status, 200);
});

test("only a brand can be saved as one", async () => {
  for (const bad of [{ colors: { primary: "red" } }, { colors: { primary: "#0f766e;}" } }, { fonts: { body: 'A"}' } }, { radius: 400 }, { radius: "8px" }, { other: 1 }, [], { about: "x".repeat(20000) }]) assert.equal((await save(bad)).ok, false, JSON.stringify(bad).slice(0, 60));
});

test("clients see it, and nothing the website said", async () => {
  const brand = { site: "bright.test", colors: { primary: "#0f766e", accent: "#f59e0b" }, fonts: { heading: "Lora", body: "Manrope" }, radius: 24, wide: true, palette: [], about: "private words" };
  const c = await client();
  const q = (await api(ana, "POST", "quotes?select=id,token", { workspace_id: ws, company_id: c.id, contact_id: c.who, title: "SEO", lines: MONTH })).data[0];
  const page = async () => (await fetch(`${APP}/q/${q.token}`)).text();
  assert.doesNotMatch(await page(), /--b-primary/);
  assert.ok((await save(brand)).ok);
  const html = await page();
  assert.match(html, /--b-primary:#0f766e/);
  assert.match(html, /\/font\?name=Lora/);
  assert.doesNotMatch(html, /private words/);
  assert.equal((await rpc(null, "brand_of", { p_kind: "quote", p_key: q.token })).ok, false, "only our server asks");
  const pdf = await fetch(`${APP}/q/${q.token}/pdf`);
  assert.equal(pdf.status, 404, "a draft has no PDF");
  assert.equal((await fetch(`${APP}/font?name=${encodeURIComponent('x");}')}`)).status, 404);
  assert.equal((await fetch(`${APP}/font/s/../../etc/passwd`)).status, 404);
});

test("the setup guide keeps its place, for admins only", async () => {
  const [w] = await get(`workspaces?id=eq.${ws}&select=setup`);
  assert.equal(w.setup, null, "an agency made any other way never sees it");
  const put = (setup, who = ana) => api(who, "PATCH", `workspaces?id=eq.${ws}`, { setup });
  assert.equal((await put({ step: "services", services: ["Local SEO"] })).data.length, 1);
  assert.equal((await put("services")).ok, false);
  assert.equal((await put({ step: "x".repeat(5000) })).ok, false);
  assert.equal((await put(null, ben)).data.length, 0, "another agency's owner changes nothing");
  assert.equal((await put(null)).data[0].setup, null);
  // The owner's role and the agency's size, the same way.
  const say = (profile, who = ana) => api(who, "PATCH", `workspaces?id=eq.${ws}`, { profile });
  assert.equal((await say({ role: "founder", team: "2-5" })).data[0].profile.role, "founder");
  assert.equal((await say("founder")).ok, false);
  assert.equal((await say({ role: "x".repeat(1200) })).ok, false);
  assert.equal((await say(null, ben)).data.length, 0);
});
