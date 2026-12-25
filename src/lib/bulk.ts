// Editing many records at once. Saves made while collecting are gathered instead of sent, so a list can turn
// "set this cell on each ticked row" into one bulk_update call, and undo it with as few calls as there are old values.

export type BulkSave = { type: string; id: string; key: string; value: unknown; place: "fields" | "row"; local?: () => void; reload?: () => void };
export type BulkGroup = { type: string; key: string; value: unknown; place: "fields" | "row"; ids: string[] };

let collecting: BulkSave[] | null = null;

/** Runs `fn` and returns the saves it asked for, without sending them. */
export function collectSaves(fn: () => void): BulkSave[] {
  const prev = collecting;
  const out: BulkSave[] = [];
  collecting = out;
  try {
    fn();
  } finally {
    collecting = prev;
  }
  return out;
}

/** Inside collectSaves, takes the save and says so; otherwise false and the caller sends it. */
export function takeSave(s: BulkSave): boolean {
  if (!collecting) return false;
  collecting.push(s);
  return true;
}

const keyOf = (v: unknown) => JSON.stringify(v ?? null);

/** The same field set to the same value on many records is one call. Repeated ids count once. */
export function groupSaves(saves: BulkSave[]): BulkGroup[] {
  const m = new Map<string, BulkGroup>();
  for (const s of saves) {
    const k = `${s.type}\u0000${s.key}\u0000${s.place}\u0000${keyOf(s.value)}`;
    const g = m.get(k) ?? { type: s.type, key: s.key, value: s.value ?? null, place: s.place, ids: [] };
    if (!g.ids.includes(s.id)) g.ids.push(s.id);
    m.set(k, g);
  }
  return [...m.values()];
}

/** Undo: records that had the same old value go back together. */
export function undoGroups(type: string, key: string, place: "fields" | "row", old: { id: string; old_value: unknown }[]): BulkGroup[] {
  return groupSaves(old.map((o) => ({ type, id: o.id, key, value: o.old_value ?? null, place })));
}

/** Splits ids into chunks the database takes in one call. */
export function chunks<T>(list: T[], size = 1000): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
