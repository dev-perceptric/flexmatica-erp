import "server-only";
import { datesOf, engine, readWidget, show, type Facts, type Shown, type Span } from "@/lib/work";
import { rpc } from "./db";

export type OpenDashboard = { name: string; agency: string; from: string; to: string; widgets: Shown[] };
/** A dashboard behind its link. The facts stay here: only what its widgets show goes out, and a task goes without its id. */
export async function openDashboard(token: string): Promise<OpenDashboard | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const d = await rpc<{ name: string; agency: string; period: Span; widgets: unknown[]; facts: Facts } | null>("dashboard_open", { p_token: token });
  if (!d) return null;
  const e = engine(d.facts), { from, to } = datesOf(d.period, d.facts.today);
  // One that can't be worked out is left out, so the rest still shows.
  const all = d.widgets.flatMap((w) => { try { return [show(e, readWidget(w), d.period)]; } catch (x) { console.error("dashboard widget:", x instanceof Error ? x.message : x); return []; } });
  const widgets = all.map((w) => (w.kind === "tasks" ? { ...w, rows: w.rows.map((t, i) => ({ ...t, id: String(i), code: "" })) } : w));
  return { name: d.name, agency: d.agency, from, to, widgets };
}
