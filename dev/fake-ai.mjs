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

// The chat about tasks. A question like `call find_tasks {"state":"open"}` asks for exactly that, and the answer repeats what came
// back. A few plain questions work too, for the screens.
const kept = new Map(); // the start of each chat, to notice when something in it was changed afterwards
function chat(b) {
  const last = b.messages.at(-1).content, results = last.filter((x) => x.type === "tool_result"), said = last.filter((x) => x.type === "text").map((x) => x.text.replace(/^<app>[\s\S]*?<\/app>\n/, "")).join("\n");
  // What the real one refuses: a call without its answer, and an answer to nothing.
  const before = b.messages.at(-2), calls = before?.role === "assistant" ? before.content.filter((x) => x.type === "tool_use").map((x) => x.id) : [];
  if (calls.sort().join() !== results.map((x) => x.tool_use_id).sort().join()) return { bad: "tool_use ids without tool_result blocks" };
  for (const [i, m] of b.messages.entries()) for (const x of m.role === "assistant" ? m.content : []) if (x.type === "thinking") {
    const was = JSON.stringify(b.messages.slice(0, i));
    if (kept.get(x.signature) !== was) return { bad: "Invalid `signature` in `thinking` block" };
  }
  if (said) {
    const direct = [...said.matchAll(/call (\w+) (\{.*\})/g)].map((m) => ({ name: m[1], input: JSON.parse(m[2]) }));
    if (direct.length) return { text: "Let me look.", calls: direct };
    if (/overdue/i.test(said)) return { calls: [{ name: "find_tasks", input: { state: "overdue" } }] };
    const move = /move (\S+) to (\w[\w ]*?) and give it to (\w+)/i.exec(said);
    if (move) return { text: "Here is the change.", calls: [{ name: "change_tasks", input: { tasks: [{ task: move[1], status: move[2], assignees: [move[3]] }] } }] };
    if (/create/i.test(said)) return { calls: [{ name: "create_tasks", input: { tasks: [{ title: "Call the new client", assignees: ["me"], due: "2031-01-02", priority: "high" }] } }] };
    return { text: `You said: ${said}` };
  }
  const got = results.map((r) => `${r.is_error ? "ERROR " : ""}${r.content}`).join("\n");
  try {
    const { tasks, found } = JSON.parse(got);
    if (found != null && !b.messages.some((m) => m.role === "user" && JSON.stringify(m.content).includes("call find_tasks"))) return { text: `**${found} overdue ${found === 1 ? "task" : "tasks"}**\n\n| Task | Who | Late |\n|---|---|---|\n${tasks.map((t) => `| [${t.code} ${t.title}](/tasks/${t.task_id}) | ${(t.assignees ?? ["nobody"])[0].split("@")[0]} | ${t.days_late} days |`).join("\n")}` };
    if (JSON.parse(got).done) return { text: "Done." };
  } catch {}
  return { text: `RESULT ${got}` };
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
  if (b.tools) {
    if (!b.stream || b.thinking?.type !== "adaptive" || b.messages.at(-1).role !== "user") return no(400, "invalid_request_error", "shape");
    const text = JSON.stringify(b.messages.at(-1).content);
    if (text.includes("test-down")) return no(529, "overloaded_error", "Overloaded");
    const a = chat(b);
    if (a.bad) return no(400, "invalid_request_error", a.bad);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (type, body) => void (res.writable && res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...body })}\n\n`));
    const signature = randomUUID(), pace = text.includes("test-slow") ? 250 : PACE;
    kept.set(signature, JSON.stringify(b.messages));
    send("message_start", { message: { id: `msg_${randomUUID()}`, type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 900, output_tokens: 1, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 } } });
    let index = 0;
    const block = async (content_block, deltas) => { send("content_block_start", { index, content_block }); for (const delta of deltas) { send("content_block_delta", { index, delta }); await wait(pace); } send("content_block_stop", { index: index++ }); };
    await block({ type: "thinking", thinking: "", signature: "" }, [{ type: "signature_delta", signature }]);
    if (a.text) await block({ type: "text", text: "" }, a.text.match(/[\s\S]{1,28}/g).map((text) => ({ type: "text_delta", text })));
    for (const c of a.calls ?? []) await block({ type: "tool_use", id: `toolu_${randomUUID()}`, name: c.name, input: {} }, JSON.stringify(c.input).match(/[\s\S]{1,40}/g).map((partial_json) => ({ type: "input_json_delta", partial_json })));
    send("message_delta", { delta: { stop_reason: text.includes("test-refuse") ? "refusal" : a.calls ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 50 } });
    send("message_stop", {});
    return res.end();
  }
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
