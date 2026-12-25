// One list of record actions, like Twenty's command menu items: the bulk bar, the right-click menu on a row or card,
// and ⌘K all read the same definitions. A list publishes its actions with the records they'd act on (the ticked
// rows, else the row with focus, else the record open beside the list); ⌘K shows them while something is picked.

export type Command<Icon = unknown> = {
  id: string;
  label: string;
  icon: Icon;
  /** Shown in red, after the others. */
  danger?: boolean;
  /** "one": only for a single record (Open). "many": only for several. Default: any number. */
  scope?: "one" | "many";
  run: (ids: string[]) => Promise<unknown> | void;
};

/** The commands that fit this many records, the dangerous ones last. */
export function commandsFor<C extends Command>(list: C[], count: number): C[] {
  if (count < 1) return [];
  const fit = list.filter((c) => (c.scope === "one" ? count === 1 : c.scope === "many" ? count > 1 : true));
  return [...fit.filter((c) => !c.danger), ...fit.filter((c) => c.danger)];
}

/** `live`: whether the list is still on screen (a list kept behind another page isn't), checked when ⌘K opens. */
export type Published<Icon = unknown> = { noun: string; ids: string[]; commands: Command<Icon>[]; live?: () => boolean };

let current: Published | null = null;
let owner: unknown = null;
const listeners = new Set<() => void>();
const sig = (p: Published | null) => JSON.stringify(p ? [p.noun, p.ids, p.commands.map((c) => c.id)] : null);

/** A list's actions and the records they'd act on now, for ⌘K. `by` is the list, so only it can take them back. */
export function publishCommands(p: Published | null, by: unknown = null) {
  const same = sig(current) === sig(p);
  current = p;
  owner = p ? by : null;
  if (!same) listeners.forEach((f) => f());
}

/** A list going off screen takes its actions back, unless another list has published since. */
export function clearCommands(by: unknown) {
  if (owner === by && current) publishCommands(null);
}

/** What ⌘K offers for the picked records, if anything. */
export const publishedCommands = () => (current && (current.live?.() ?? true) ? current : null);

export function onCommands(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
