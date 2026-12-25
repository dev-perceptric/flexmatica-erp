// A stand-in for Claude on one computer, for trying AI-written proposals without an account: npm run ai. Nothing leaves the
// computer. It answers like the real one, piece by piece, with slides made from the template it was given. Words in the goals or
// the request change what it does: "test-slow", "test-refuse", "test-broken-once", "test-down", "test-lies".
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(new URL(process.env.AI_API ?? "http://127.0.0.1:12115").port);
const PACE = Number(process.env.AI_PACE ?? 12); // milliseconds between pieces
const asked = [];
const broken = new Set();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const inside = (text, tag) => new RegExp(`<${tag}>\n([\\s\\S]*?)\n</${tag}>`).exec(text)?.[1] ?? "";

const TEXT = {
  "Current situation": (c) => `${c} depends on referrals for most new patients. Its three locations share one page on the website, so people searching for treatment nearby rarely find the right practice.`,
  Overview: (c, a) => `${a} proposes a search program for ${c}. It starts with the three location pages, repairs the technical problems found in the call, and then adds content for the treatments with the highest margins.`,
};
const CARDS = { Goals: [["Local visibility", "A page for each of the three locations that ranks nearby"], ["Implant enquiries", "More visits from people comparing implant treatment"], ["Clear reporting", "Calls and bookings shown per location every month"]] };

function write(user, change) {
  const facts = JSON.parse(inside(user, "records"));
  const [client, agency] = [facts.client?.name ?? "The client", facts.agency.name];
  const slides = JSON.parse(inside(user, change ? "slides" : "template"));
  const ask = inside(user, "change_request");
  const fill = (s) => s.replaceAll("{{client}}", client).replaceAll("{{agency}}", agency);
  const out = slides.map((s) => {
    const same = { from: s.id, layout: s.layout, heading: fill(s.heading), text: fill(s.text), items: s.items };
    if (change) return same;
    if (s.layout === "cover") return { ...same, heading: `Search growth plan for ${client}`, text: "Three locations, one clear program", items: [] };
    if (TEXT[s.heading]) return { ...same, text: TEXT[s.heading](client, agency) };
    if (CARDS[s.heading]) return { ...same, text: `Priorities from the call with ${facts.contact?.name ?? client}`, items: CARDS[s.heading].map(([title, text]) => ({ title, text, value: "" })) };
    if (/numbers|chart/.test(s.layout)) return { ...same, items: user.includes("test-lies") ? [{ title: "More leads", text: "", value: "+312%" }, { title: "New patients a month", text: "", value: "40" }] : [] };
    if (s.layout === "quote") return { ...same, text: user.includes("test-lies") ? "The best agency we ever hired." : "", items: user.includes("test-lies") ? [{ title: "Invented Person", text: "CEO", value: "" }] : [] };
    if (s.layout === "team") return { ...same, items: [] };
    if (s.layout === "services" || s.layout === "pricing") return { ...same, text: s.layout === "services" ? "The work that covers these goals" : "", items: [] };
    return same;
  });
  if (change) {
    out[1] = { ...out[1], text: `Shorter now: ${agency} improves how ${client} is found.` };
    if (/timeline/i.test(ask) && !out.some((s) => s.layout === "timeline")) out.splice(3, 0, { from: "", layout: "timeline", heading: "Schedule", text: "", items: [{ title: "Foundation", text: "Audit and tracking", value: "Month 1" }] });
  }
  if (user.includes("test-lies")) out[1] = { ...out[1], text: `${out[1].text} Clients like this grow 85% in a year.` };
  return { title: `SEO retainer for ${client}`, slides: out, reply: change ? "The overview is shorter. Everything else is unchanged." : `The proposal is built around ${client}'s locations and treatments, from the call notes and the client record.`, missing: change ? [] : ["Results from a similar client", "Testimonial", "Team members and photos"] };
}

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString();
  const json = (status, body) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  if (req.url === "/_test") return json(200, asked);
  const no = (status, type, message) => json(status, { type: "error", error: { type, message }, request_id: `req_${randomUUID()}` });
  if (!req.url.startsWith("/v1/messages") || req.method !== "POST") return no(404, "not_found_error", "Not found");
  if (!/^Bearer ./.test(req.headers.authorization ?? "")) return no(401, "authentication_error", "invalid API key");
  const b = JSON.parse(text);
  asked.push({ ...b, beta: req.headers["anthropic-beta"] });
  // What the real one refuses today.
  for (const k of ["temperature", "top_p", "top_k", "tool_choice"]) if (k in b) return no(400, "invalid_request_error", `${k}: not supported`);
  if (!b.stream || b.thinking?.type !== "adaptive" || b.output_config?.format?.type !== "json_schema" || b.messages.at(-1).role !== "user") return no(400, "invalid_request_error", "shape");
  const user = b.messages[0].content;
  if (user.includes("test-down")) return no(529, "overloaded_error", "Overloaded");
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  let open = true;
  res.on("close", () => { open = false; });
  const send = (type, body) => void (open && res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...body })}\n\n`));
  const pace = user.includes("test-slow") ? 60 : PACE;
  send("message_start", { message: { id: `msg_${randomUUID()}`, type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5200, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 1400 } } });
  const block = async (index, content_block, deltas) => {
    send("content_block_start", { index, content_block });
    for (const delta of deltas) { if (!open) return; send("content_block_delta", { index, delta }); await wait(delta.thinking ? pace * 25 : pace); }
    send("content_block_stop", { index });
  };
  const titles = b.system.length > 1 ? ["Reading the current slides", "Applying the change"] : ["Reading the call notes", "Matching services to goals", "Outlining the slides"];
  await block(0, { type: "thinking", thinking: "", signature: "" }, titles.map((t) => ({ type: "thinking_delta", thinking: `${t}\n` })));
  const end = (stop_reason) => { send("message_delta", { delta: { stop_reason, stop_sequence: null, ...(stop_reason === "refusal" ? { stop_details: { type: "refusal", category: null, explanation: null } } : {}) }, usage: { output_tokens: 2900 } }); send("message_stop", {}); res.end(); };
  if (user.includes("test-refuse")) return end("refusal");
  const answer = JSON.stringify(write(user, b.system.length > 1));
  const once = /test-broken-once-\S+/.exec(user)?.[0];
  const cut = once && !broken.has(once);
  if (cut) broken.add(once);
  await block(1, { type: "text", text: "" }, (cut ? answer.slice(0, 700) : answer).match(/[\s\S]{1,28}/g).map((text) => ({ type: "text_delta", text })));
  end(cut ? "schema_enforcement_failed" : "end_turn");
}).listen(PORT, "127.0.0.1", () => console.log(`Stand-in for Claude on http://127.0.0.1:${PORT}`));
