import "server-only";
import { actionsOf, askedText, ScriptError, seen, type Facts } from "@/lib/scripts";
import { asUser, Refused, rpc } from "./db";
import { runCode } from "./sandbox";
import { personOf } from "./token";

type Taken = { run: number; try: number; code: string | null; facts: Facts | null };
async function result(code: string, facts: Facts, where: "run" | "try") {
  const ran = await runCode(code, { task: seen(facts), today: facts.today }, where);
  if (ran.problem) return { ...ran, actions: [] };
  // Its own list can be anything, if it went looking for it.
  try { return { ...ran, actions: actionsOf(ran.asked, facts) }; } catch (e) { return { ...ran, actions: [], problem: e instanceof ScriptError ? e.message : "It asked for something unknown" }; }
}

/** Runs what automations asked for, one after the other. Says how many there were. */
export async function runScripts(most = 100): Promise<number> {
  for (let i = 0; i < most; i++) {
    const t = await rpc<Taken | null>("scripts_take", {});
    if (!t) return i;
    const none = (problem: string) => ({ actions: [], log: [] as string[], problem }), own = { p_run: t.run, p_try: t.try };
    const r = !t.facts ? none("Its task isn't in a project anymore") : !t.code ? none("Scripts are turned off")
      : await result(t.code, t.facts, "run").catch((e) => { console.error("Script", e instanceof Error ? e.message : e); return none("It couldn't be run"); });
    // One that can't be kept says so, and the others go on.
    try { await rpc("script_done", { ...own, p_actions: r.actions, p_log: r.log.join("\n"), p_problem: r.problem }); }
    catch (e) { console.error("Script", e instanceof Error ? e.message : e); await rpc("script_done", { ...own, p_actions: [], p_log: "", p_problem: "What it asked for couldn't be saved" }); }
  }
  return most;
}

const trying = new Set<string>();
/** What a script would do to a task. Nothing is changed. */
export async function tryScript(token: string, b: { ws?: unknown; task?: unknown; code?: unknown }) {
  if (typeof b.code !== "string" || !b.code.trim()) throw new Refused("Write the script first");
  if (b.code.length > 20_000) throw new Refused("A script can have 20,000 letters");
  const facts = await asUser<Facts>(token, "script_try", { p_ws: b.ws, p_task: b.task });
  const who = personOf(token);
  if (trying.has(who)) throw new Refused("Your last try is still running. Please try again in a moment.");
  trying.add(who);
  const r = await result(b.code, facts, "try").finally(() => trying.delete(who));
  return { problem: r.problem, log: r.log, changes: r.problem ? [] : r.asked.map(askedText) };
}

export function keepScripts(): void {
  const go = async () => {
    try { await runScripts(); } catch (e) { console.error("Scripts", e instanceof Error ? e.message : e); }
    setTimeout(() => void go(), 5000).unref();
  };
  void go();
}
