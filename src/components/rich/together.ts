import { Extension, type Editor } from "@tiptap/core";
import { collab, getVersion, receiveTransaction, sendableSteps } from "prosemirror-collab";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Step } from "@tiptap/pm/transform";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { LiveNews, Wrote } from "@/lib/server/live";
import type { Doc } from "@/lib/rich";

// Two people in one text. Each window holds the text at a version, plus what it typed since. It sends that with the version it knows.
// When someone else was first, it takes their steps, the library fits its own in after them, and it sends again. So every window ends
// with the same text, and an answer that got lost brings nothing in twice: its steps come back under its own name.

export type Since = { epoch: number; version: number; title: string; write: boolean; doc?: Doc | null; steps?: [unknown, string][] };
export type Saving = "saved" | "saving" | "offline";
type Seat = { client: string; user: string; at: [number, number, number] | null };
export type LiveOn = {
  saving: (s: Saving) => void;
  who: (users: string[]) => void;
  state: (s: { title: string; write: boolean }) => void;
  /** The text came another way: the whole page is read again. `unsent` is what was typed here and no longer fits, `late` that too much happened since. */
  again: (unsent: Doc | null, late: boolean) => void;
  gone: () => void;
  /** Something around the text changed, like a comment. */
  talk: () => void;
  refused: (why: string) => void;
};
type Asks = { token: () => Promise<string | null>; since: (epoch: number, version: number) => Promise<Since>; nameOf: (user: string) => string };

// Pages that were left with something still to send. They keep trying as long as the window is open, and it asks before it closes.
const leaving = new Set<Live>();
/** Shows text of a page that's closed already and can't be saved any more. The app fills this in. */
export const afterwards = { lost: (doc: Doc) => { void doc; } };
if (typeof window !== "undefined") window.addEventListener("beforeunload", (e) => { const left = [...leaving].filter((l) => l.unsent()); if (left.length) { for (const l of left) void l.push(); e.preventDefault(); } });

const OTHERS = new PluginKey<DecorationSet>("others");
const COLORS = ["#2f5fd0", "#0f8a7a", "#c2570c", "#a33ea1", "#b3261e", "#5a6b1f"];
export const colorOf = (user: string) => COLORS[[...user].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length]!;

function caret(name: string, color: string) {
  const el = document.createElement("span");
  el.className = "rich-caret";
  el.style.setProperty("--caret", color);
  const tag = document.createElement("span");
  tag.textContent = name;
  el.append(tag);
  return el;
}

export class Live {
  private editor: Editor | null = null;
  /** Kept apart from the editor, so what's left to send still goes once the page is closed. */
  private state: EditorState | null = null;
  private seats = new Map<string, Seat>();
  private key = "";
  private busy = false;
  private over = false;
  private closed = false;
  private tries = 0;
  private run = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private hereTimer: ReturnType<typeof setTimeout> | undefined;
  private line: AbortController | null = null;
  readonly client = `w-${crypto.randomUUID()}`;
  constructor(readonly page: string, readonly epoch: number, readonly version: number, private ask: Asks, public on: LiveOn, /** Someone who can only read never sends anything. */ private writes = true) {}

  extension() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const live = this;
    return Extension.create({
      name: "together",
      addProseMirrorPlugins: () => [
        collab({ version: live.version, clientID: live.client }),
        new Plugin<DecorationSet>({
          key: OTHERS,
          state: { init: () => DecorationSet.empty, apply: (tr, was) => (tr.getMeta(OTHERS) as DecorationSet | undefined) ?? was.map(tr.mapping, tr.doc) },
          props: { decorations(s) { return OTHERS.getState(s); } },
        }),
      ],
      onTransaction({ editor, transaction }) { live.state = editor.state; if (transaction.docChanged) live.changed(); },
      onSelectionUpdate() { live.here(); },
    });
  }
  start(editor: Editor) {
    this.editor = editor;
    this.state = editor.state;
    this.closed = false;
    leaving.delete(this);
    void this.listen();
  }
  /** Closes the line. What wasn't sent yet still goes. */
  stop() {
    this.closed = true;
    this.editor = null;
    this.line?.abort();
    clearTimeout(this.hereTimer);
    if (this.unsent()) { leaving.add(this); void this.push(); }
  }
  unsent() { return this.writes && !this.over && !!this.state && !!sendableSteps(this.state); }
  private apply(tr: Transaction) {
    if (this.editor && !this.editor.isDestroyed) this.editor.view.dispatch(tr);
    else if (this.state) this.state = this.state.apply(tr);
  }

  private async post(body: object, signal?: AbortSignal) {
    const token = await this.ask.token();
    return fetch("/api/pages", { method: "POST", signal, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ page: this.page, client: this.client, ...body }) });
  }

  /** Lets everyone else look: a comment, a lock, another title. */
  look() { void this.post({ op: "look" }).catch(() => {}); }

  // Sending ------------------------------------------------------------------------------------------------------------
  private changed() {
    if (!this.unsent()) return;
    this.on.saving(this.tries ? "offline" : "saving");
    if (this.busy || this.timer) return;
    // A long page goes less often, since all of it goes along.
    this.timer = setTimeout(() => void this.push(), Math.min(1500, 250 + (this.state?.doc.nodeSize ?? 0) / 100));
  }
  async push(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.busy || this.over || !this.state || !this.writes) return;
    const mine = sendableSteps(this.state);
    if (!mine) { this.on.saving("saved"); return; }
    this.busy = true;
    const { steps } = mine;
    let next = 0;
    try {
      const res = await this.post({ op: "write", epoch: this.epoch, version: mine.version, steps: steps.map((s) => s.toJSON() as unknown), doc: this.state.doc.toJSON() as unknown });
      const out = (await res.json().catch(() => ({}))) as Wrote & { error?: string };
      if (!res.ok) {
        if (res.status < 500 && out.error && res.status !== 429) { this.refuse(out.error); return; }
        throw new Error("later");
      }
      this.tries = 0;
      // With a version, the text went in, cleaned. What was typed since then, or without one, isn't anywhere yet.
      if (out.again) { this.again(out.version == null || (sendableSteps(this.state)?.steps.length ?? 0) > steps.length); return; }
      if (out.behind) await this.pull();
      else if (out.version && this.state && getVersion(this.state) === mine.version) this.apply(receiveTransaction(this.state, steps, steps.map(() => this.client)));
    } catch {
      this.tries += 1;
      this.on.saving("offline");
      next = Math.min(20_000, 1000 * 2 ** (this.tries - 1));
    } finally {
      this.busy = false;
    }
    if (this.over) return;
    if (!this.unsent()) { leaving.delete(this); this.on.saving("saved"); this.here(); return; }
    this.timer = setTimeout(() => void this.push(), next);
  }
  private refuse(why: string) { const doc = this.mine(); this.over = true; this.line?.abort(); if (this.closed) this.left(doc); else this.on.refused(why); }
  private mine() { return this.state && sendableSteps(this.state) ? (this.state.doc.toJSON() as Doc) : null; }
  /** Nobody looks at this page anymore, so it's told another way. */
  private left(doc: Doc | null) { leaving.delete(this); if (doc) afterwards.lost(doc); }
  private again(lost: boolean, late = false) {
    if (this.over) return;
    this.over = true;
    this.line?.abort();
    const doc = lost ? this.mine() : null;
    if (this.closed) this.left(doc); else this.on.again(doc, late);
  }

  // Getting ------------------------------------------------------------------------------------------------------------
  private pulling: Promise<void> | null = null;
  pull(): Promise<void> {
    this.pulling ??= (async () => {
      if (!this.state || this.over) return;
      const from = getVersion(this.state);
      const s = await this.ask.since(this.epoch, from);
      if (this.over || !this.state) return;
      if (!s.steps) return this.again(true, s.epoch === this.epoch);
      this.take(from, s.steps);
    })().finally(() => { this.pulling = null; });
    return this.pulling;
  }
  private take(from: number, steps: [unknown, string][]) {
    if (!this.state) return;
    const rest = steps.slice(getVersion(this.state) - from);
    if (!rest.length) return;
    const schema = this.state.schema;
    try {
      this.apply(receiveTransaction(this.state, rest.map((s) => Step.fromJSON(schema, s[0])), rest.map((s) => s[1]), { mapSelectionBackward: true }).setMeta("preventAutolink", true));
    } catch { this.again(true); }
  }

  private async listen() {
    // Closed and opened again at once, the old line must not come back next to the new one.
    const run = ++this.run, off = () => this.closed || this.over || run !== this.run;
    for (let wait = 0; !off(); wait = Math.min(15_000, wait * 2 || 1000)) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      if (off()) return;
      const line = (this.line = new AbortController());
      try {
        const res = await this.post({ op: "open" }, line.signal);
        if (!res.ok || !res.body) {
          if (res.status < 500 && res.status !== 401 && /not found/i.test(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "")) return this.on.gone();
          continue;
        }
        const read = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let rest = "";
        // Quiet for long means the line is dead, since something comes every few seconds.
        for (;;) {
          let late: ReturnType<typeof setTimeout> | undefined;
          const { done, value } = await Promise.race([read.read(), new Promise<never>((_, no) => { late = setTimeout(() => { line.abort(); no(new Error("quiet")); }, 40_000); })]).finally(() => clearTimeout(late));
          if (done) break;
          wait = 0;
          const lines = (rest + value).split("\n");
          rest = lines.pop()!;
          for (const l of lines) this.hear(JSON.parse(l) as LiveNews);
        }
      } catch {}
      if (off()) return;
      this.seats.clear();
      this.on.who([]); this.draw();
    }
  }
  private hear(n: LiveNews) {
    if (this.closed || this.over || !this.state) return;
    if (n.t === "hello") this.key = n.key;
    else if (n.t === "gone") { this.over = true; this.on.gone(); }
    else if (n.t === "talk") this.on.talk();
    else if (n.t === "look") void this.pull().catch(() => {});
    else if (n.t === "steps") {
      if (n.epoch !== this.epoch || n.from > getVersion(this.state)) return void this.pull().catch(() => {});
      this.take(n.from, n.steps.map((s) => [s, n.client]));
    } else if (n.t === "state") {
      if (n.write) this.writes = true;
      this.on.state(n);
      if (n.epoch !== this.epoch || n.version > getVersion(this.state)) { if (!this.busy) void this.pull().catch(() => {}); }
      if (this.unsent() && this.tries) void this.push();
    } else if (n.t === "who") {
      this.seats = new Map(n.seats.filter((s) => s.client !== this.client).map((s) => [s.client, s]));
      this.on.who([...new Set(n.seats.filter((s) => s.client !== this.client).map((s) => s.user))]);
      this.draw();
    } else if (n.t === "at") {
      const seat = this.seats.get(n.client);
      if (seat) { this.seats.set(n.client, { ...seat, at: n.at }); this.draw(n.client); }
    }
  }

  // Cursors ------------------------------------------------------------------------------------------------------------
  private here() {
    if (this.hereTimer || !this.key || this.closed) return;
    this.hereTimer = setTimeout(() => {
      this.hereTimer = undefined;
      const e = this.editor;
      // While something is on its way, positions here and there differ. It says so after.
      if (!e || e.isDestroyed || !e.isFocused || this.unsent()) return;
      const { anchor, head } = e.state.selection;
      void this.post({ op: "here", key: this.key, at: [anchor, head, getVersion(e.state)] }).catch(() => {});
    }, 200);
  }
  /** Draws the cursors. One that moved gets its new place, the rest stay where the text took them. */
  private draw(only?: string) {
    const e = this.editor;
    if (!e || e.isDestroyed) return;
    const max = e.state.doc.content.size;
    const make = (s: Seat): Decoration[] => {
      if (!s.at) return [];
      const [a, h] = [Math.min(s.at[0], max), Math.min(s.at[1], max)], color = colorOf(s.user);
      const spec = { client: s.client };
      return [
        ...(a === h ? [] : [Decoration.inline(Math.min(a, h), Math.max(a, h), { style: `background-color:${color}2b` }, spec)]),
        Decoration.widget(h, () => caret(this.ask.nameOf(s.user), color), { key: `${s.client}:${s.user}`, side: 10, ignoreSelection: true, ...spec }),
      ];
    };
    const was = OTHERS.getState(e.state) ?? DecorationSet.empty;
    const drop = was.find(undefined, undefined, (x) => (only ? x.client === only : !this.seats.has(x.client as string)));
    const has = new Set(was.find().map((d) => (d.spec as { client: string }).client));
    const fresh = [...this.seats.values()].filter((s) => (only ? s.client === only : !has.has(s.client))).flatMap(make);
    if (!drop.length && !fresh.length) return;
    e.view.dispatch(e.state.tr.setMeta(OTHERS, was.remove(drop).add(e.state.doc, fresh)).setMeta("addToHistory", false));
  }
}
