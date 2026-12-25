// A stand-in for Resend on one computer, for trying emails without an account: npm run mail. Nothing leaves the computer.
// Open http://127.0.0.1:12113 to read what was sent. It checks the fields of each request, remembers every key as the real
// one does, and can refuse, lose an answer, or report that an address doesn't exist.
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(new URL(process.env.RESEND_API ?? "http://127.0.0.1:12113").port);
const APP = process.env.APP ?? "http://127.0.0.1:3000";
const SECRET = process.env.RESEND_WEBHOOK_SECRET ?? "whsec_bG9jYWw=";
const FIELDS = ["from", "to", "reply_to", "subject", "html", "text", "attachments", "tags"];
const inbox = [];
const keys = new Map(); // key: what was asked, and the id it got
const next = new Map(); // address: what to do with its next emails: rate, quota, invalid, down, lose
const refuse = { rate: [429, "rate_limit_exceeded"], quota: [429, "daily_quota_exceeded"], invalid: [422, "validation_error"], down: [500, "internal_server_error"] };

/** What's wrong with a request, or nothing. */
function wrong(b) {
  const extra = Object.keys(b).find((k) => !FIELDS.includes(k));
  if (extra) return `Unknown field ${extra}`;
  if (!/^"[^"\\<>\r\n]+" <[^\s<>@]+@[^\s<>@]+>$/.test(b.from ?? "")) return "Invalid `from` field";
  if (!Array.isArray(b.to) || !b.to.length || b.to.some((t) => !/^[^\s@]+@[^\s@]+$/.test(t))) return "Invalid `to` field";
  if (!b.subject || /[\r\n]/.test(b.subject)) return "Invalid `subject` field";
  if (!b.html || !b.text) return "Missing `html` or `text` field";
  for (const a of b.attachments ?? []) if (!a.filename || !a.content || Buffer.from(a.content, "base64").toString("base64") !== a.content) return "Invalid attachment";
  for (const t of b.tags ?? []) if (!/^[\w-]{1,256}$/.test(t.name) || !/^[\w-]{1,256}$/.test(t.value)) return "Invalid tag";
}
async function report(mail, type, more) {
  const body = JSON.stringify({ type, created_at: new Date().toISOString(), data: { email_id: mail.id, from: mail.from, to: mail.to, subject: mail.subject, tags: Object.fromEntries(mail.tags.map((t) => [t.name, t.value])), ...more } });
  const [id, at] = [`msg_${randomUUID()}`, String(Math.floor(Date.now() / 1000))];
  const sign = createHmac("sha256", Buffer.from(SECRET.replace("whsec_", ""), "base64")).update(`${id}.${at}.${body}`).digest("base64");
  return (await fetch(`${APP}/api/mail/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "svix-id": id, "svix-timestamp": at, "svix-signature": `v1,${sign}` }, body })).status;
}

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString();
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const json = (status, body, headers = {}) => res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(JSON.stringify(body));
  const no = (status, name, message, headers) => json(status, { statusCode: status, name, message }, headers);

  if (url.pathname === "/emails" && req.method === "POST") {
    if (!/^Bearer re_/.test(req.headers.authorization ?? "")) return no(401, "missing_api_key", "Missing API key");
    const how = next.get(JSON.parse(text).to?.[0])?.shift();
    if (refuse[how]) return no(...refuse[how], `Test: ${how}`, how === "rate" ? { "retry-after": "1" } : {});
    const key = req.headers["idempotency-key"];
    const had = keys.get(key);
    if (had) return had.text === text ? json(200, { id: had.id }) : no(409, "invalid_idempotent_request", "This idempotency key was used with a different payload");
    const body = JSON.parse(text);
    const bad = wrong(body);
    if (bad) return no(422, "validation_error", bad);
    const mail = { id: randomUUID(), at: new Date().toISOString(), ...body };
    inbox.push(mail);
    keys.set(key, { text, id: mail.id });
    if (how === "lose") return req.socket.destroy();
    return json(200, { id: mail.id });
  }
  if (url.pathname === "/_test") {
    if (req.method === "GET") return json(200, inbox.filter((m) => !url.searchParams.has("to") || m.to.includes(url.searchParams.get("to"))));
    const body = JSON.parse(text || "{}");
    if (body.next) next.set(body.to, body.next);
    const mail = inbox.find((m) => m.id === (body.bounce ?? body.spam));
    if (!mail) return json(200, {});
    return json(200, { status: await (body.bounce ? report(mail, "email.bounced", { bounce: { type: "Permanent", subType: "General", message: "The recipient's mailbox does not exist" } }) : report(mail, "email.complained")) });
  }
  const one = inbox.find((m) => `/${m.id}` === url.pathname);
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(one ? one.html : `<!doctype html><title>Sent emails</title><body style="font:14px system-ui;max-width:760px;margin:32px auto"><h1>Sent emails</h1>${[...inbox].reverse().map((m) => `<p><a href="/${m.id}">${esc(m.subject)}</a><br>${esc(m.to.join(", "))}, ${m.at}${m.attachments ? `, ${esc(m.attachments.map((a) => a.filename).join(", "))}` : ""}</p>`).join("") || "<p>None yet</p>"}`);
}).listen(PORT, "127.0.0.1", () => console.log(`The stand-in for Resend is on http://127.0.0.1:${PORT}`));
