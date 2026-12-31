import "server-only";
import { Worker } from "node:worker_threads";
import type { Asked } from "@/lib/scripts";

// Runs code an agency wrote. It gets an engine of its own (QuickJS, compiled to WebAssembly) that knows no files, no network and
// nothing of this server: only the task it's given as text, and text comes back. The engine is told to stop after a moment. A few
// heavy things don't listen to that, so it has a thread of its own, which is ended from outside whatever it's doing.

const MOST_MS = 300, END_MS = 1500, MOST_TEXT = 60_000;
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
(async () => {
  const { newQuickJSWASMModuleFromVariant } = need("quickjs-emscripten-core");
  const variant = need("@jitl/quickjs-singlefile-cjs-release-sync");
  const js = await newQuickJSWASMModuleFromVariant(variant.default ?? variant);
  const rt = js.newRuntime(), end = Date.now() + w.ms;
  rt.setMemoryLimit(16 << 20); rt.setMaxStackSize(256 << 10); rt.setInterruptHandler(() => Date.now() > end);
  const x = rt.newContext();
  const facts = x.newString(w.facts); x.setProp(x.global, "__facts", facts); facts.dispose();
  const run = (code, name) => { const r = x.evalCode(code, name); if (r.error) { const e = x.dump(r.error); r.error.dispose(); return { problem: e }; } const v = x.dump(r.value); r.value.dispose(); return { value: v }; };
  const started = run(w.prelude, "start.js");
  const ran = started.problem ? started : run(w.code, "script");
  const got = run("JSON.stringify([__asked, __log])", "end.js");
  parentPort.postMessage({ problem: ran.problem ?? got.problem ?? null, late: Date.now() > end, got: typeof got.value === "string" ? got.value.slice(0, w.most + 1) : null });
})().catch((e) => parentPort.postMessage({ problem: { message: String(e && e.message) }, host: true, got: null }));
`;

let busy = 0;
const waiting: (() => void)[] = [];
async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (busy >= 2) await new Promise<void>((go) => waiting.push(go));
  else busy++;
  try { return await work(); } finally { const next = waiting.shift(); if (next) next(); else busy--; }
}

export type Ran = { asked: Asked[]; log: string[]; problem: string | null };
const failed = (problem: string): Ran => ({ asked: [], log: [], problem });
/** Runs a script on what it may see. Whatever goes wrong in it is said in `problem`. */
export const runCode = (code: string, facts: { task: unknown; today: string }): Promise<Ran> =>
  turn(() => new Promise<Ran>((done) => {
    const thread = new Worker(THREAD, { eval: true, env: {}, stdin: false, stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 }, workerData: { root: `${process.cwd()}/package.json`, prelude: PRELUDE, code: `"use strict";${code}`, facts: JSON.stringify(facts), ms: MOST_MS, most: MOST_TEXT } });
    const end = (r: Ran) => { clearTimeout(clock); void thread.terminate(); done(r); };
    const clock = setTimeout(() => end(failed("It took too long")), END_MS);
    thread.once("error", (e) => { console.error("Script", e.message); end(failed("It took too much memory")); });
    thread.once("message", (m: { problem: { name?: string; message?: string; stack?: string } | string | null; late: boolean; host?: boolean; got: string | null }) => {
      if (m.host) { console.error("Script", m.problem); return end(failed("Scripts can't run right now")); }
      let asked: Asked[] = [], log: string[] = [];
      if (m.got && m.got.length > MOST_TEXT) return end(failed("It asked for too much"));
      try { [asked, log] = JSON.parse(m.got ?? "[[],[]]") as [Asked[], string[]]; } catch { return end(failed("It didn't finish")); }
      const p = m.problem;
      if (!p) return end({ asked, log, problem: null });
      const text = typeof p === "string" ? p : String(p.message ?? "Something went wrong"), line = typeof p === "string" ? null : /script:(\d+)/.exec(p.stack ?? "")?.[1];
      end({ asked: [], log, problem: (m.late ? "It took too long" : /out of memory/i.test(text) ? "It took too much memory" : `${text}${line ? `, on line ${line}` : ""}`).slice(0, 300) });
    });
  }));
