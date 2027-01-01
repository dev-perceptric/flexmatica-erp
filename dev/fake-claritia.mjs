// A stand-in for Claritia on one computer, for trying emails without an account: npm run mail. Nothing leaves the computer.
// Open http://127.0.0.1:12113 to read what was sent. It checks the fields of each request as Claritia does, remembers every
// key, blocks an address that bounced, and can refuse, lose an answer, or report that an address doesn't exist.
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(new URL(process.env.CLARITIA_API ?? "http://127.0.0.1:12113").port);
const APP = process.env.APP ?? "http://127.0.0.1:3000";
const SECRET = process.env.CLARITIA_WEBHOOK_SECRET ?? "whsec_local";
const FIELDS = ["email", "from_name", "to", "reply_to", "subject", "html", "text", "attachments", "tags"];
const inbox = [];
const received = new Map();
const events = []; // what the app said happened to its people
const keys = new Map(); // key: the id it got
const blocked = new Set();
const next = new Map(); // address: what to do with its next emails: rate, quota, paused, invalid, down, lose
const refuse = {
  rate: [429, "rate_limited", { "retry-after": "1" }], quota: [429, "transactional_quota_exceeded", { "retry-after": "864000" }],
  paused: [403, "transactional_paused"], invalid: [400, "validation_failed"], down: [500, "internal_error"],
};
const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What's wrong with a request, or nothing. */
function wrong(b) {
  const extra = Object.keys(b).find((k) => !FIELDS.includes(k));
  if (extra) return `Unknown field ${extra}`;
  if (!/^[a-z0-9-]{1,80}$/.test(b.email ?? "")) return "email";
  if (!b.from_name || b.from_name.length > 100 || /[\r\n]/.test(b.from_name)) return "from_name";
  if (!ADDRESS.test(b.to ?? "") || (b.reply_to !== undefined && !ADDRESS.test(b.reply_to))) return "to or reply_to";
  if (!b.subject || b.subject.length > 200 || /[\r\n]/.test(b.subject)) return "subject";
  if (!b.html || !b.text || b.html.length > 500_000 || b.text.length > 500_000) return "html or text";
  if ((b.attachments ?? []).length > 5) return "attachments";
  for (const a of b.attachments ?? []) if (!a.filename || !a.content || Buffer.from(a.content, "base64").toString("base64") !== a.content) return "attachments";
  if ((b.tags ?? []).length > 5) return "tags";
  for (const t of b.tags ?? []) if (!/^[\w-]{1,256}$/.test(t.name) || !/^[\w-]{1,256}$/.test(t.value)) return "tags";
}
async function report(mail, type, more) {
  const at = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, event: type, created_at: new Date().toISOString(), workspace_id: randomUUID(), test: false, data: { id: mail.id, email: mail.email, transactional: true, to: mail.to, skip_reason: null, error: null, bounce: null, tags: mail.tags, ...more } });
  const sign = `t=${at},v1=${createHmac("sha256", SECRET).update(`${at}.${body}`).digest("hex")}`;
  return (await fetch(`${APP}/api/mail/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "claritia-signature": sign, "x-claritia-signature": sign }, body })).status;
}

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString();
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const json = (status, body, headers = {}) => res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(JSON.stringify(body));
  const no = (status, code, message, headers) => json(status, { error: { type: "error", code, message }, request_id: `req_${randomUUID()}` }, headers);

  // Resend's side: emails that came in for a project. A test leaves one here, then tells the app its id.
  if (url.pathname === "/resend/_receive" && req.method === "POST") { const m = JSON.parse(text); received.set(m.id, m); return json(200, {}); }
  const got = /^\/resend\/emails\/receiving\/([\w-]+)(?:\/attachments\/([\w-]+))?$/.exec(url.pathname);
  if (got) {
    const m = received.get(got[1]), a = m?.attachments?.find((x) => x.id === got[2]);
    if (!m || (got[2] && !a)) return no(404, "not_found", "Not found");
    return json(200, a ? { id: a.id, download_url: `http://127.0.0.1:${PORT}/resend/file/${m.id}/${a.id}` } : m);
  }
  const file = /^\/resend\/file\/([\w-]+)\/([\w-]+)$/.exec(url.pathname);
  // `down`: how many times the file doesn't answer first.
  if (file) { const a = received.get(file[1]).attachments.find((x) => x.id === file[2]); return a.down-- > 0 ? res.writeHead(503).end() : res.writeHead(200).end(a.body); }

  if (url.pathname === "/api/v1/emails/send" && req.method === "POST") {
    if (!/^Bearer \S/.test(req.headers.authorization ?? "")) return no(401, "invalid_api_key", "Missing API key");
    const how = next.get(JSON.parse(text).to)?.shift();
    if (refuse[how]) return no(refuse[how][0], refuse[how][1], `Test: ${how}`, refuse[how][2]);
    const key = req.headers["idempotency-key"];
    const had = keys.get(key);
    // As the real one: the same key is the same email, whatever else changed.
    if (had) return json(200, { id: had, status: "sent", repeat: true });
    const body = JSON.parse(text);
    const bad = wrong(body);
    if (bad) return no(400, "validation_failed", bad);
    if (blocked.has(body.to)) return json(202, { id: randomUUID(), status: "suppressed", repeat: false });
    const mail = { id: randomUUID(), at: new Date().toISOString(), ...body };
    inbox.push(mail);
    keys.set(key, mail.id);
    if (how === "lose") return req.socket.destroy();
    return json(202, { id: mail.id, status: "queued", repeat: false });
  }
  if (url.pathname === "/api/v1/events" && req.method === "POST") {
    if (!/^Bearer \S/.test(req.headers.authorization ?? "")) return no(401, "invalid_api_key", "Missing API key");
    const b = JSON.parse(text);
    const how = next.get(b.email)?.shift();
    if (refuse[how]) return no(refuse[how][0], refuse[how][1], `Test: ${how}`, refuse[how][2]);
    const key = req.headers["idempotency-key"];
    if (keys.has(key)) return json(202, { id: keys.get(key), repeat: true });
    const extra = Object.keys(b).find((k) => !["event", "email", "properties", "fields", "add_contact", "consent"].includes(k));
    if (extra || !/^[\w.:-]{1,100}$/.test(b.event ?? "") || !ADDRESS.test(b.email ?? "") || !["opt_in", "soft_opt_in"].includes(b.consent)) return no(400, "invalid_request", extra ?? "event, email or consent");
    const id = randomUUID();
    keys.set(key, id);
    events.push({ id, at: new Date().toISOString(), ...b });
    if (how === "lose") return req.socket.destroy();
    return json(202, { id, event: b.event, contact_id: randomUUID(), workflows: 1, emails: [], repeat: false });
  }
  if (url.pathname === "/_events") return json(200, events.filter((e) => e.email === url.searchParams.get("email")));
  if (url.pathname === "/_test") {
    if (req.method === "GET") return json(200, inbox.filter((m) => !url.searchParams.has("to") || m.to === url.searchParams.get("to")));
    const body = JSON.parse(text || "{}");
    if (body.next) next.set(body.to, body.next);
    const mail = inbox.find((m) => m.id === (body.bounce ?? body.spam));
    if (!mail) return json(200, {});
    blocked.add(mail.to);
    return json(200, { status: await (body.bounce ? report(mail, "email.bounced", { status: "bounced", bounce: "hard" }) : report(mail, "email.complained", { status: "complained" })) });
  }
  const one = inbox.find((m) => `/${m.id}` === url.pathname);
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(one ? one.html : `<!doctype html><title>Sent emails</title><body style="font:14px system-ui;max-width:760px;margin:32px auto"><h1>Sent emails</h1>${[...inbox].reverse().map((m) => `<p><a href="/${m.id}">${esc(m.subject)}</a><br>${esc(m.to)}, ${m.at}${m.attachments ? `, ${esc(m.attachments.map((a) => a.filename).join(", "))}` : ""}</p>`).join("") || "<p>None yet</p>"}`);
}).listen(PORT, "127.0.0.1", () => console.log(`The stand-in for Claritia is on http://127.0.0.1:${PORT}`));
