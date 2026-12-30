// The single keys: what each does, and when a press counts. Pure, for tests.

export type Go = { keys: string; label: string; path: string; /** Opens the window for a new one once its list is there. */ make?: string };
export const GO: Go[] = [
  { keys: "g h", label: "Home", path: "/" },
  { keys: "g i", label: "Inbox", path: "/inbox" },
  { keys: "g t", label: "My tasks", path: "/tasks" },
  { keys: "g a", label: "All tasks", path: "/tasks/all" },
  { keys: "g p", label: "Projects", path: "/projects" },
  { keys: "g w", label: "Wiki", path: "/wiki" },
  { keys: "g c", label: "Clients", path: "/clients" },
  { keys: "g o", label: "People", path: "/people" },
  { keys: "g d", label: "Deals", path: "/deals" },
  { keys: "g m", label: "Meetings", path: "/meetings" },
  { keys: "g q", label: "Quotes", path: "/quotes" },
  { keys: "g v", label: "Invoices", path: "/invoices" },
  { keys: "g r", label: "Reports", path: "/reports" },
  { keys: "g s", label: "Settings", path: "/settings" },
];
/** Lists with no key of their own, still found in search. */
export const PLACES: Go[] = [
  { keys: "", label: "Proposals", path: "/proposals" }, { keys: "", label: "Contracts", path: "/contracts" }, { keys: "", label: "Payments", path: "/payments" }, { keys: "", label: "Forms", path: "/forms" },
  { keys: "", label: "Running cycles", path: "/projects/cycles" }, { keys: "", label: "Project templates", path: "/projects/templates" }, { keys: "", label: "Drafts", path: "/tasks/drafts" }, { keys: "", label: "Archived tasks", path: "/tasks/archived" }, { keys: "", label: "Trash", path: "/tasks/trash" }, { keys: "", label: "Private pages", path: "/wiki/private" }, { keys: "", label: "Page templates", path: "/wiki/templates" },
];
export const NEW: Go[] = [
  { keys: "n t", label: "New task", path: "/tasks/all", make: "tasks" },
  { keys: "n p", label: "New project", path: "/projects", make: "projects" },
  { keys: "n c", label: "New client", path: "/clients", make: "clients" },
  { keys: "n d", label: "New deal", path: "/deals", make: "deals" },
  { keys: "n q", label: "New quote", path: "/quotes", make: "quotes" },
];
export const NOTE_KEYS = "n n";

type Press = { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean };
/** What was pressed as one name, or null when it's not a single key. Capital letters count as their small ones, so Caps Lock doesn't matter. */
export const keyName = (e: Press) => (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || e.key === " " ? null : e.key.toLowerCase());

/**
 * What a press means after what came before it: something to run, the start of two keys, or nothing. A key that doesn't fit after the
 * first one is taken by itself.
 */
export function readKey(before: string, key: string, known: readonly string[]): { run?: string; wait?: string } {
  const both = before ? `${before} ${key}` : key;
  if (known.includes(both)) return { run: both };
  if (known.some((k) => k.startsWith(`${both} `))) return { wait: both };
  return before ? readKey("", key, known) : {};
}
