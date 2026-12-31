import "server-only";
import { actionsOf, askedText, ScriptError, seen, type Facts } from "@/lib/scripts";
import { asUser, Refused, rpc } from "./db";
import { runCode } from "./sandbox";

type Taken = { run: number; try: number; code: string | null; facts: Facts | null };
async function result(code: string, facts: Facts) {
  const ran = await runCode(code, { task: seen(facts), today: facts.today });
  if (ran.problem) return { ...ran, actions: [] };
  // Its own list can be anything, if it went looking for it.
  try { return { ...ran, actions: actionsOf(ran.asked, facts) }; } catch (e) { return { ...ran, actions: [], problem: e instanceof ScriptError ? e.message : "It asked for something unknown" }; }
}

/** Runs what automations asked for, one after the other. Says how many there were. */
export async function runScripts(most = 100): Promise<number> {
  for (let i = 0; i < most; i++) {
    const t = await rpc<Taken | null>("scripts_take", {});
    if (!t) return i;
    const r = t.code && t.facts ? await result(t.code, t.facts) : { actions: [], log: [], problem: "Scripts are turned off" };
    await rpc("script_done", { p_run: t.run, p_try: t.try, p_actions: r.actions, p_log: r.log.join("\n"), p_problem: r.problem });
  }
  return most;
}

/** What a script would do to a task. Nothing is changed. */
export async function tryScript(token: string, b: { ws?: unknown; task?: unknown; code?: unknown }) {
  if (typeof b.code !== "string" || !b.code.trim()) throw new Refused("Write the script first");
  if (b.code.length > 20_000) throw new Refused("A script can have 20,000 letters");
  const facts = await asUser<Facts>(token, "script_try", { p_ws: b.ws, p_task: b.task });
  const r = await result(b.code, facts);
  return { problem: r.problem, log: r.log, changes: r.problem ? [] : r.asked.map(askedText) };
}

export function keepScripts(): void {
  const go = async () => {
    try { await runScripts(); } catch (e) { console.error("Scripts", e instanceof Error ? e.message : e); }
    setTimeout(() => void go(), 5000).unref();
  };
  void go();
}
