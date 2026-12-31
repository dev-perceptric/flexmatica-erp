// The agency's own roles: what a member may see and change, by area. The database keeps to it (db/051_roles.sql), and the
// screens only leave out what wouldn't open.

export const AREAS = [
  { value: "clients", label: "Clients", hint: "Clients, people, deals, meetings and forms" },
  { value: "sales", label: "Sales", hint: "Quotes, proposals and contracts" },
  { value: "billing", label: "Billing", hint: "Invoices, payments and money on Home" },
  { value: "projects", label: "Projects", hint: "Projects, their tasks, goals and teams" },
  { value: "wiki", label: "Wiki", hint: "Pages outside projects" },
] as const;
export type Area = (typeof AREAS)[number]["value"];
export type Level = "none" | "view" | "edit";
export type Can = Record<Area, Level>;
export const LEVELS: { value: Level; label: string }[] = [{ value: "edit", label: "Can edit" }, { value: "view", label: "Can view" }, { value: "none", label: "No access" }];
export const FULL: Can = { clients: "edit", sales: "edit", billing: "edit", projects: "edit", wiki: "edit" };

/** Whether someone may look at an area, or change it. No role of the agency's own means everything. */
export const may = (can: Can | null | undefined, area: Area, change = false) => !can || (change ? can[area] === "edit" : can[area] !== "none");

/** A quote and an invoice are a client's, so seeing them takes seeing clients. */
export function withArea(can: Can, area: Area, level: Level): Can {
  const next = { ...can, [area]: level };
  if (area === "clients" && level === "none") return { ...next, sales: "none", billing: "none" };
  if ((area === "sales" || area === "billing") && level !== "none" && next.clients === "none") next.clients = "view";
  return next;
}

/** A role in one line: "Edits projects. Views clients." */
export function roleText(can: Can): string {
  const names = (l: Level) => AREAS.filter((a) => can[a.value] === l).map((a) => a.label.toLowerCase());
  const edit = names("edit"), view = names("view");
  if (edit.length === AREAS.length) return "Edits everything";
  const list = (n: string[]) => (n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : n[0]);
  return [edit.length ? `Edits ${list(edit)}` : "", view.length ? `Views ${list(view)}` : ""].filter(Boolean).join(". ") || "Own tasks only";
}

const PATHS: [string, Area][] = [
  ["/clients", "clients"], ["/people", "clients"], ["/deals", "clients"], ["/meetings", "clients"], ["/forms", "clients"],
  ["/quotes", "sales"], ["/proposals", "sales"], ["/contracts", "sales"], ["/reports/quotes", "sales"], ["/reports/forecast", "sales"],
  ["/invoices", "billing"], ["/payments", "billing"], ["/reports/unpaid", "billing"], ["/reports/clients", "billing"],
  ["/projects", "projects"], ["/reports/tasks", "projects"], ["/reports/workload", "projects"], ["/reports/time", "projects"],
  ["/wiki", "wiki"],
];
/** The area a page belongs to, or null when it's for everyone. */
export function areaOf(path: string): Area | null {
  if (path === "/reports") return "billing";
  return PATHS.find(([p]) => path === p || path.startsWith(`${p}/`))?.[1] ?? null;
}
