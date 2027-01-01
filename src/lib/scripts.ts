// What a script of the agency's own sees and can ask for (docs/logic.md, section 50). A script never changes anything itself: it
// says what should change in names, and here those become the actions of an automation.
import { PRIORITIES } from "./projects.ts";
import type { Action, Kind, Option } from "./rules.ts";

type Named = { id: string; name: string };
export type Facts = {
  today: string;
  project: { id: string; name: string };
  task: { id: string; code: string; title: string; status: string; priority: string; type: string | null; start_on: string | null; due_on: string | null; done_at: string | null; labels: string[]; assignees: string[]; fields: Record<string, unknown> };
  more: { description: string | null; estimate: number | null; created_on: string; milestone: string | null; client: boolean; subtasks: number; open_subtasks: number };
  around: { assignees: string[]; /** The project's labels. */ labels: string[]; states: Named[]; types: Named[]; milestones: Named[]; fields: (Named & { kind: Kind; options: Option[] })[]; people: { id: string; email: string }[] };
};
/** One thing a script asked for. */
export type Asked = { set: string; to: unknown } | { comment: string } | { archive: true };
export class ScriptError extends Error {}

/** What the script finds in `task`. */
export const seen = (f: Facts) => ({ ...f.task, ...f.more, project: f.project.name });

/** Without what a database can't hold: the sign with number 0, and emojis that were cut in half. */
export const sound = (s: string) => s.replace(/\0/g, "").replace(/\p{Surrogate}/gu, "");
const cut = (v: unknown, n: number) => sound(String(v).slice(0, n));
/** What came back from a script, or null when it isn't what one can ask for: scripts can reach into their own list. */
export function readRun(text: string): { asked: Asked[]; log: string[] } | null {
  const all = JSON.parse(text, (_, v: unknown) => (typeof v === "string" ? sound(v) : v)) as unknown;
  if (!Array.isArray(all) || !Array.isArray(all[0]) || !Array.isArray(all[1])) return null;
  const [asked, log] = all as [unknown[], unknown[]];
  const fine = (x: unknown) => !!x && typeof x === "object" && ("comment" in x ? typeof x.comment === "string" : "archive" in x || ("set" in x && typeof x.set === "string"));
  return asked.every(fine) && log.every((l) => typeof l === "string") ? { asked: asked as Asked[], log: log as string[] } : null;
}

const low = (v: unknown) => String(v ?? "").trim().toLowerCase();
function find<T extends { name: string }>(list: T[], v: unknown, what: string): T {
  const x = list.find((y) => low(y.name) === low(v));
  if (!x) throw new ScriptError(`There is no ${what} “${cut(v, 60)}”${list.length ? `. There is ${list.slice(0, 8).map((y) => y.name).join(", ")}` : ""}`);
  return x;
}
const many = (v: unknown): unknown[] => (v == null || v === "" ? [] : Array.isArray(v) ? v : [v]);
const DAY = /^\d{4}-\d\d-\d\d$/;
function dayOf(v: unknown, what: string): string {
  const s = String(v);
  if (!DAY.test(s) || Number.isNaN(Date.parse(s)) || new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) throw new ScriptError(`“${what}” needs a day like 2027-01-31`);
  return s;
}

/** The actions for what was asked, in the same order. */
export function actionsOf(asked: Asked[], f: Facts): Action[] {
  if (asked.length > 50) throw new ScriptError("A script can ask for 50 changes");
  const person = (v: unknown) => { const p = f.around.people.find((x) => low(x.email) === low(v)); if (!p) throw new ScriptError(`Nobody with the address “${cut(v, 80)}” can open this project`); return p.id; };
  // As it is after the changes before this one.
  let labels = f.task.labels, people = f.around.assignees;
  return asked.flatMap((x): Action[] => {
    if ("comment" in x) { const text = String(x.comment ?? "").trim(); if (!text) throw new ScriptError("A comment needs a text"); return [{ do: "comment", text: cut(text, 2000) }]; }
    if ("archive" in x) return [{ do: "archive" }];
    const to = x.to;
    switch (low(x.set)) {
      case "status": return [{ do: "state", to: find(f.around.states, to, "status").id }];
      case "type": return [{ do: "type", to: find(f.around.types, to, "type").id }];
      case "priority": return [{ do: "priority", to: find(PRIORITIES.map((p) => ({ name: p.label, value: p.value })), to == null || to === "" ? "None" : to, "priority").value }];
      case "milestone": return to == null || to === "" ? [{ do: "milestone", clear: true }] : [{ do: "milestone", to: find(f.around.milestones, to, "milestone").id }];
      case "client": return [{ do: "shared", on: to === true }];
      case "due": return [to == null || to === "" ? { do: "due", clear: true } : { do: "due", in: Math.round((Date.parse(dayOf(to, "due")) - Date.parse(f.today)) / 86_400_000) }];
      case "assignees": {
        const next = [...new Set(many(to).map(person))], was = people;
        people = next;
        return next.length ? [{ do: "assign", how: "only", people: next }] : was.length ? [{ do: "assign", how: "drop", people: was }] : [];
      }
      case "labels": {
        const next = [...new Set(many(to).map((l) => sound(String(l)).trim()).filter(Boolean))], was = labels;
        // One that's there already can be longer, from before or from another app.
        const long = next.find((l) => l.length > 40 && ![...was, ...f.around.labels].some((w) => low(w) === low(l)));
        if (long) throw new ScriptError(`A label has up to 40 characters, so “${cut(long, 60)}” can't be added`);
        const add = next.filter((l) => !was.some((w) => low(w) === low(l))), drop = was.filter((w) => !next.some((l) => low(l) === low(w)));
        labels = next;
        return [...(drop.length ? [{ do: "labels", how: "drop", labels: drop } as Action] : []), ...(add.length ? [{ do: "labels", how: "add", labels: add } as Action] : [])];
      }
    }
    const field = find(f.around.fields, x.set, "field");
    const put = (value?: unknown): Action[] => [{ do: "field", field: field.id, ...(value === undefined ? {} : { value }) }];
    if (field.kind === "formula") throw new ScriptError(`“${field.name}” is worked out from other fields`);
    if (to == null || to === "" || (Array.isArray(to) && !to.length)) return put();
    if (field.kind === "choice") return put(find(field.options, to, `choice in “${field.name}”`).id);
    if (field.kind === "choices") return put(many(to).map((v) => find(field.options, v, `choice in “${field.name}”`).id));
    if (field.kind === "people") return put(many(to).map(person));
    if (field.kind === "yes") return put(to === true ? true : undefined);
    if (field.kind === "date") return put(dayOf(to, field.name));
    if (field.kind === "number" || field.kind === "rating" || field.kind === "slider") { const n = Number(to); if (!Number.isFinite(n)) throw new ScriptError(`“${field.name}” needs a number`); return put(n); }
    return put(String(to));
  });
}

/** What was asked for, one line each, for trying a script out. */
export const askedText = (a: Asked): string => ("comment" in a ? `Add the comment “${a.comment}”` : "archive" in a ? "Archive the task" : `Set ${a.set} to ${a.to == null || a.to === "" || (Array.isArray(a.to) && !a.to.length) ? "nothing" : Array.isArray(a.to) ? a.to.join(", ") : String(a.to)}`);

export const EXAMPLE = `// A task that is urgent and has no date is due in 3 days.
if (task.priority === "urgent" && !task.due_on) {
  set("due", addDays(today, 3));
  comment("Urgent, so it's due on " + addDays(today, 3) + ".");
}
`;
