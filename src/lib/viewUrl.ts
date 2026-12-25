// A list's filters, sorts and search kept in the page address, so a filtered list can be shared by link and survives
// a reload: /companies?view=<saved view>&f=<filters>. `f` is the state as short JSON in base64url. Reading it back
// checks every part, since an address can hold anything: unknown conditions, deep groups and long lists drop out.

import { isGroup, OPS_ALL, type Filter, type FilterGroup, type Op, type Sort } from "./viewFilters.ts";

export type UrlView = { filters?: Filter[]; where?: FilterGroup | null; sorts?: Sort[]; search?: string };

const MAX_RULES = 30;
const MAX_DEPTH = 3;
const MAX_TEXT = 500;
const MAX_VALUES = 500;
const MAX_SORTS = 5;

const text = (x: unknown, max = MAX_TEXT) => (typeof x === "string" ? x.slice(0, max) : undefined);

function cleanRule(x: unknown): Filter | null {
  if (!x || typeof x !== "object") return null;
  const r = x as Record<string, unknown>;
  const key = text(r.key, 300);
  const op = r.op as Op;
  if (!key || !OPS_ALL.includes(op)) return null;
  const out: Filter = { key, op };
  const value = text(r.value);
  if (value !== undefined) out.value = value;
  if (Array.isArray(r.values)) out.values = r.values.filter((v): v is string => typeof v === "string").slice(0, MAX_VALUES).map((v) => v.slice(0, MAX_TEXT));
  if (r.quant === "all" || r.quant === "none") out.quant = r.quant;
  return out;
}

function cleanGroup(x: unknown, depth: number, budget: { left: number }): FilterGroup | null {
  if (!isGroup(x as FilterGroup) || depth > MAX_DEPTH) return null;
  const g = x as FilterGroup;
  const items: (Filter | FilterGroup)[] = [];
  for (const it of g.items) {
    if (budget.left <= 0) break;
    if (isGroup(it as FilterGroup)) {
      const sub = cleanGroup(it, depth + 1, budget);
      if (sub) items.push(sub);
    } else {
      const r = cleanRule(it);
      if (r) {
        items.push(r);
        budget.left--;
      }
    }
  }
  return { op: g.op === "or" ? "or" : "and", items };
}

const cleanSort = (x: unknown): Sort | null => {
  const s = x as Record<string, unknown> | null;
  const key = s && typeof s === "object" ? text(s.key, 300) : undefined;
  return key ? { key, dir: s!.dir === "desc" ? "desc" : "asc" } : null;
};

function toBase64Url(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** The state as an address part, or "" when there's nothing to keep. */
export function encodeView(s: UrlView): string {
  const o: Record<string, unknown> = {};
  // A part that's there, even empty, stands for a change from the view: no filters where the view had some.
  if (s.filters) o.f = s.filters;
  if (s.where) o.w = s.where;
  if (s.sorts) o.s = s.sorts;
  if (s.search?.trim()) o.q = s.search;
  return Object.keys(o).length ? toBase64Url(JSON.stringify(o)) : "";
}

/** The state an address part stands for, checked part by part, or null when it can't be read. */
export function decodeView(part: string | null | undefined): UrlView | null {
  if (!part || part.length > 20_000) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(fromBase64Url(part));
  } catch {
    return null;
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const out: UrlView = {};
  const budget = { left: MAX_RULES };
  if (Array.isArray(o.f)) {
    out.filters = [];
    for (const x of o.f) {
      if (budget.left <= 0) break;
      const r = cleanRule(x);
      if (r) {
        out.filters.push(r);
        budget.left--;
      }
    }
  }
  if (o.w) out.where = cleanGroup(o.w, 1, budget);
  if (Array.isArray(o.s)) out.sorts = o.s.map(cleanSort).filter((x): x is Sort => !!x).slice(0, MAX_SORTS);
  const q = text(o.q, 200);
  if (q) out.search = q;
  return out;
}

/** The address with the list's state in it: other parts (like ?q=) stay as they are. */
export function withViewParams(href: string, view: string | null, state: string): string {
  const u = new URL(href);
  if (view) u.searchParams.set("view", view);
  else u.searchParams.delete("view");
  if (state) u.searchParams.set("f", state);
  else u.searchParams.delete("f");
  return `${u.pathname}${u.search}${u.hash}`;
}
