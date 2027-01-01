import "server-only";
import { Worker } from "node:worker_threads";
import { Refused } from "./db";
import { readRun, sound, type Asked } from "@/lib/scripts";

// Runs code an agency wrote. It gets an engine of its own (QuickJS, compiled to WebAssembly) that knows no files, no network and
// nothing of this server: only the task it's given as text, and text comes back. The engine is told to stop after a moment. A few
// heavy things don't listen to that, so it has a thread of its own, which is ended from outside whatever it's doing.

const MOST_MS = 300, END_MS = 1500, MOST_TEXT = 60_000, MOST_MEMORY = 64 << 20;
const PRELUDE = `
const { task, today } = JSON.parse(__facts), __asked = [], __log = [];
const set = (name, to) => { __asked.push({ set: String(name), to: to === undefined ? null : to }); };
const comment = (text) => { __asked.push({ comment: String(text) }); };
const archive = () => { __asked.push({ archive: true }); };
const log = (...x) => { if (__log.length < 200) __log.push(x.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(" ").slice(0, 1000)); };
const console = { log };
const addDays = (day, n) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
`;
const THREAD = `
const { parentPort, workerData: w } = require("node:worker_threads");
const need = require("node:module").createRequire(w.root);
// The engine counts only part of what it uses, so its memory has a wall of its own.
let full = false, ready = false;
const grow = WebAssembly.Memory.prototype.grow;
WebAssembly.Memory.prototype.grow = function (n) { if (this.buffer.byteLength + n * 65536 > w.memory) { full = true; throw new RangeError("full"); } return grow.call(this, n); };
// Whatever was thrown, as words. It can be anything, also something that throws when it's read.
const say = (e) => { try { const o = e && typeof e === "object"; const m = o ? e.message : e; return { text: String(m === undefined || m === null || m === "" ? "Something went wrong" : typeof m === "object" ? JSON.stringify(m) : m).slice(0, 300), line: o ? (/script:(\\d+)/.exec(String(e.stack)) || [])[1] : undefined }; } catch { return { text: "Something went wrong" }; } };
(async () => {
  const { newQuickJSWASMModuleFromVariant } = need("quickjs-emscripten-core");
  const variant = need("@jitl/quickjs-singlefile-cjs-release-sync");
  const js = await newQuickJSWASMModuleFromVariant(variant.default ?? variant);
  const rt = js.newRuntime(), end = Date.now() + w.ms;
  rt.setMemoryLimit(16 << 20); rt.setMaxStackSize(256 << 10); rt.setInterruptHandler(() => Date.now() > end);
  const x = rt.newContext();
  ready = true;
  const facts = x.newString(w.facts); x.setProp(x.global, "__facts", facts); facts.dispose();
  const run = (code, name, keep) => { const r = x.evalCode(code, name); if (r.error) { const e = say(x.dump(r.error)); r.error.dispose(); return { problem: e }; } if (!keep) return { last: r.value }; const v = x.dump(r.value); r.value.dispose(); return { value: v }; };
  // What a script does after a wait is part of it, and so is what goes wrong there.
  const rest = (last) => { const r = rt.executePendingJobs(); if (r.error) { const e = say(x.dump(r.error)); r.error.dispose(); return { problem: e }; } const p = x.getPromiseState(last); if (p.type !== "rejected") return {}; const e = say(x.dump(p.error)); p.error.dispose(); return { problem: e }; };
  const started = run(w.prelude, "start.js");
  const ran = started.problem ? started : run(w.code, "script");
  if (ran.last) Object.assign(ran, rest(ran.last));
  const got = run("JSON.stringify([__asked, __log])", "end.js", true);
  parentPort.postMessage({ problem: ran.problem ?? got.problem ?? null, late: Date.now() > end, full, got: typeof got.value === "string" ? got.value.slice(0, w.most + 1) : null });
})().catch((e) => parentPort.postMessage({ problem: say(e), broke: ready, host: !ready, late: false, full, got: null }));
`;

/** Two at a time in each line, so trying scripts out never holds up the ones that automations run. */
function line(most: number) {
  let busy = 0;
  const waiting: (() => void)[] = [];
  return async <T,>(work: () => Promise<T>): Promise<T> => {
    if (busy >= 2 && waiting.length >= most) throw new Refused("Many scripts are being tried right now. Please try again in a moment.");
    if (busy >= 2) await new Promise<void>((go) => waiting.push(go));
    else busy++;
    try { return await work(); } finally { const next = waiting.shift(); if (next) next(); else busy--; }
  };
}
const LINES = { run: line(Infinity), try: line(10) };

export type Ran = { asked: Asked[]; log: string[]; problem: string | null };
const failed = (problem: string): Ran => ({ asked: [], log: [], problem });
/** Runs a script on what it may see. Whatever goes wrong in it is said in `problem`. */
export const runCode = (code: string, facts: { task: unknown; today: string }, where: keyof typeof LINES = "run"): Promise<Ran> =>
  LINES[where](() => new Promise<Ran>((done) => {
    const thread = new Worker(THREAD, { eval: true, env: {}, stdin: false, stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 }, workerData: { root: `${process.cwd()}/package.json`, prelude: PRELUDE, code: `"use strict";${code}`, facts: JSON.stringify(facts), ms: MOST_MS, most: MOST_TEXT, memory: MOST_MEMORY } });
    const end = (r: Ran) => { clearTimeout(clock); void thread.terminate(); done(r); };
    const clock = setTimeout(() => end(failed("It took too long")), END_MS);
    thread.once("error", (e) => { console.error("Script", e.message); end(failed("It took too much memory")); });
    thread.once("message", (m: { problem: { text: string; line?: string } | null; late: boolean; full: boolean; broke?: boolean; host?: boolean; got: string | null }) => {
      try {
        if (m.host) { console.error("Script", m.problem?.text); return end(failed("Scripts can't run right now")); }
        if (m.late) return end(failed("It took too long"));
        if (m.full) return end(failed("It took too much memory"));
        if (m.broke) return end(failed("It took too much memory, or something in it is nested too deeply"));
        if (m.got && m.got.length > MOST_TEXT) return end(failed("It asked for too much"));
        const said = m.got === null ? null : readRun(m.got), p = m.problem;
        if (p) return end({ asked: [], log: said?.log ?? [], problem: sound(`${p.text}${p.line ? `, on line ${p.line}` : ""}`.slice(0, 300)) });
        end(said ? { ...said, problem: null } : failed("It asked for something unknown"));
      } catch { end(failed("It asked for something unknown")); }
    });
  }));
