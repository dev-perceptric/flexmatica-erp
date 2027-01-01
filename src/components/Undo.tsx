"use client";

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { toastIn, toastOut } from "@/lib/motion";
import { plainError } from "@/lib/plainError";

// Undo after delete: the rows hide at once and the delete runs 10 seconds later, unless Undo is pressed. `doLater`
// does the same for any action, like sending an email 5 seconds after Send.
// Lists filter out `useHidden()` ids; <UndoHost /> (mounted once) shows the toasts. `notify` uses the same spot for a
// short line with one action, like "2 not saved, Retry", in place of a dialog. Toasts stack, newest at the bottom, up
// to three at a time; pointing at one holds its countdown.

/** A countdown that can be held while someone points at its toast. */
type Clock = { left: number; since: number; handle: ReturnType<typeof setTimeout> | null; fire: () => void };
const clock = (ms: number, fire: () => void): Clock => ({ left: ms, since: Date.now(), handle: setTimeout(fire, ms), fire });
const stopClock = (c: Clock) => {
  if (c.handle) clearTimeout(c.handle);
  c.handle = null;
};
const holdClock = (c: Clock) => {
  if (!c.handle) return;
  stopClock(c);
  c.left -= Date.now() - c.since;
};
/** After a hold it runs on, with at least a moment left to read it. */
const goClock = (c: Clock) => {
  if (c.handle) return;
  c.left = Math.max(c.left, 2_000);
  c.since = Date.now();
  c.handle = setTimeout(c.fire, c.left);
};

type Action = { label: string; run: () => void };
type Pending = { key: number; label: string; ids: string[]; commit: () => Promise<unknown>; after?: () => void; clock: Clock; done?: boolean; onUndo?: () => void; onFail?: () => void; fail?: string; retry?: () => void };
type Notice = { key: number; label: string; action?: Action; clock: Clock };
type Toast = { key: number; label: string; action?: Action; leaving?: boolean };

const WAIT = 10_000;
const SHOW = 8_000;
const MAX = 3;
let pending: Pending[] = [];
let notices: Notice[] = [];
let toasts: readonly Toast[] = [];
let hidden: ReadonlySet<string> = new Set();
let next = 1;
const listeners = new Set<() => void>();
const emit = (idsChanged = false) => {
  if (idsChanged) hidden = new Set(pending.flatMap((p) => p.ids));
  for (const l of listeners) l();
};

/** Takes a toast away: it plays out first when it's on screen, at once when it isn't. */
function retire(key: number) {
  const i = toasts.findIndex((t) => t.key === key);
  if (i < 0) return;
  const onScreen = i >= toasts.length - MAX;
  toasts = onScreen ? toasts.map((t) => (t.key === key ? { ...t, leaving: true } : t)) : toasts.filter((t) => t.key !== key);
}
/** Called once a toast has played out. */
function drop(key: number) {
  toasts = toasts.filter((t) => t.key !== key);
  emit();
}

async function run(p: Pending) {
  stopClock(p.clock);
  if (p.done) return;
  p.done = true;
  // Undo is no longer on offer once the delete runs; the rows stay hidden until it's done.
  retire(p.key);
  emit();
  let failed = false;
  let why = "";
  try {
    await p.commit();
  } catch (e) {
    failed = true;
    why = String(e);
  }
  pending = pending.filter((x) => x.key !== p.key);
  emit(true);
  p.after?.();
  // The rows come back; one line offers to try again.
  if (failed) {
    p.onFail?.();
    // Trying again wouldn't change this answer.
    const kept = /signed (quote|contract) can't be deleted/.exec(why)?.[1];
    if (kept) return notify(`A client with a signed ${kept} can't be deleted`);
    // So is one the database gives its reason for, like someone who still has to sign.
    const reason = why.replace(/^\w*Error: /, "");
    if (/can't be deleted/.test(reason) && plainError(reason, "") === reason) return notify(reason);
    notify(p.fail ?? "Couldn't delete. Try again.", { label: "Retry", run: p.retry ?? (() => deleteLater(p.label, p.ids, p.commit, p.after)) });
  }
}

/** Hide these ids now and delete them in 10 seconds. `after` runs once the delete is done (a reload). */
export function deleteLater(label: string, ids: string[], commit: () => Promise<unknown>, after?: () => void) {
  const key = next++;
  const p: Pending = { key, label, ids, commit, after, clock: clock(WAIT, () => void run(p)) };
  pending = [...pending, p];
  toasts = [...toasts, { key, label, action: { label: "Undo", run: () => undo(key) } }];
  emit(true);
}

/**
 * Do something in `wait` ms (10 seconds unless set) unless Undo is pressed, with `label` on the line meanwhile
 * ("Sending to Dana"). The button reads `undoLabel` ("Recall"), or Undo. `onUndo` puts things back; `onFail` runs
 * when it still fails after its own retries, before the line with Retry. Leaving the page runs it at once.
 */
export function doLater(label: string, commit: () => Promise<unknown>, o: { wait?: number; onUndo?: () => void; onFail?: () => void; fail?: string; after?: () => void; undoLabel?: string } = {}) {
  const key = next++;
  const p: Pending = { key, label, ids: [], commit, after: o.after, onUndo: o.onUndo, onFail: o.onFail, fail: o.fail, clock: clock(o.wait ?? WAIT, () => void run(p)) };
  p.retry = () => void run({ ...p, key: next++, done: false, onFail: undefined, retry: p.retry });
  pending = [...pending, p];
  toasts = [...toasts, { key, label, action: { label: o.undoLabel ?? "Undo", run: () => undo(key) } }];
  emit(true);
}

function undo(key: number) {
  const p = pending.find((x) => x.key === key);
  if (!p || p.done) return;
  stopClock(p.clock);
  pending = pending.filter((x) => x !== p);
  retire(key);
  emit(true);
  p.onUndo?.();
}

/** Bring back the last delete. */
export function undoLast() {
  const p = pending.filter((x) => !x.done).at(-1);
  if (p) undo(p.key);
}

/** One short line at the bottom of the screen for 8 seconds, with an optional action. */
export function notify(text: string, action?: { label: string; run: () => void }) {
  // A technical message never shows as it is: one plain line instead.
  const label = plainError(text, action ? "Couldn't finish that. Try again." : "Something went wrong. Try again.");
  // The same line again replaces the one showing, and plays in fresh.
  for (const n of notices.filter((n) => n.label === label)) {
    stopClock(n.clock);
    toasts = toasts.filter((t) => t.key !== n.key);
  }
  notices = notices.filter((n) => n.label !== label);
  const key = next++;
  const n: Notice = { key, label, action, clock: clock(SHOW, () => closeNotice(key)) };
  notices = [...notices, n];
  toasts = [...toasts, { key, label, action }];
  emit();
}

function closeNotice(key: number) {
  const n = notices.find((x) => x.key === key);
  if (!n) return;
  stopClock(n.clock);
  notices = notices.filter((x) => x !== n);
  retire(key);
  emit();
}

const clockOf = (key: number) => pending.find((p) => p.key === key && !p.done)?.clock ?? notices.find((n) => n.key === key)?.clock;

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const EMPTY: ReadonlySet<string> = new Set();
const NONE: readonly Toast[] = [];

/** Ids waiting to be deleted, to leave out of lists. */
export const useHidden = () => useSyncExternalStore(subscribe, () => hidden, () => EMPTY);

function ToastRow({ toast }: { toast: Toast }) {
  const box = useRef<HTMLDivElement>(null);
  // It comes up when it's made and plays out before it goes.
  useLayoutEffect(() => void toastIn(box.current), []);
  useEffect(() => {
    if (!toast.leaving) return;
    let live = true;
    void toastOut(box.current).then(() => live && drop(toast.key));
    return () => {
      live = false;
    };
  }, [toast.leaving, toast.key]);
  const hold = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") return;
    const c = clockOf(toast.key);
    if (c) holdClock(c);
  };
  const go = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") return;
    const c = clockOf(toast.key);
    if (c) goClock(c);
  };
  return (
    <div
      ref={box}
      onPointerEnter={hold}
      onPointerLeave={go}
      className={`pointer-events-auto flex w-max max-w-[calc(100vw-32px)] min-h-11 items-center gap-4 rounded-lg bg-panel py-1.5 pl-3 text-[13px] font-medium text-ink shadow-pop ${toast.action ? "pr-1.5" : "pr-3"}`}
    >
      <span className="min-w-0 wrap-break-word">{toast.label}</span>
      {toast.action ? (
        <button
          type="button"
          disabled={toast.leaving}
          onClick={() => {
            const run = toast.action!.run;
            if (notices.some((n) => n.key === toast.key)) closeNotice(toast.key);
            run();
          }}
          className="min-h-8 shrink-0 rounded-round px-3 text-[12px] font-medium text-brand transition-[background-color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] hover:bg-brand-soft active:scale-[0.98]"
        >
          {toast.action.label}
        </button>
      ) : null}
    </div>
  );
}

export function UndoHost() {
  const list = useSyncExternalStore(subscribe, () => toasts, () => NONE);
  const waiting = useSyncExternalStore(
    subscribe,
    () => pending.some((p) => !p.done),
    () => false,
  );
  useEffect(() => {
    // Leaving the page runs every waiting delete now.
    const flush = () => pending.forEach((p) => void run(p));
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);
  useEffect(() => {
    if (!waiting) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "z" && !(e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable=true]"))) {
        e.preventDefault();
        undoLast();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [waiting]);
  // The spot stays on the page, empty, so a new line in it is read out.
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(20px+env(safe-area-inset-bottom))] z-[95] flex flex-col items-center gap-2">
      {list.slice(-MAX).map((t) => (
        <ToastRow key={t.key} toast={t} />
      ))}
    </div>
  );
}
