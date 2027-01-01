/** A teammate's name from their email: "sam.lee@x.com" as "Sam Lee". */
export const nameFromEmail = (email: string) =>
  email
    .split("@")[0]!
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ") || email;

/** How each of a list's records is called when it stands alone: its name, with something more about it when two share the name. */
export function nameTwice(list: { id: string; name: string; more: string }[]): Map<string, string> {
  const count = (of: string[]) => of.reduce((m, x) => m.set(x.toLowerCase(), (m.get(x.toLowerCase()) ?? 0) + 1), new Map<string, number>());
  const names = count(list.map((x) => x.name));
  const full = (x: { name: string; more: string }) => `${x.name} (${x.more})`;
  const fulls = count(list.map(full));
  const seen = new Map<string, number>();
  return new Map(list.map((x) => {
    if (names.get(x.name.toLowerCase()) === 1) return [x.id, x.name];
    const text = full(x);
    const n = (seen.get(text.toLowerCase()) ?? 0) + 1;
    seen.set(text.toLowerCase(), n);
    // Both were added on one day and have no website: they're numbered.
    return [x.id, fulls.get(text.toLowerCase()) === 1 ? text : `${x.name} (${x.more}, ${n})`];
  }));
}
