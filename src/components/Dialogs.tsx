"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { dialogIn, dialogOut, fadeIn, fadeOut, stop } from "@/lib/motion";
import { useOverlay } from "./Overlay";
import { Button, inputClass } from "./ui";

// The app's own pop-up questions, in place of the browser's prompt, confirm and alert boxes.
// Call askText, askConfirm or tell from anywhere; <DialogHost /> (mounted once) shows them, one at a time. The keyboard
// stays inside while one is open, Escape answers no, and focus goes back to where it was when the last one closes.

type Request =
  | { kind: "text"; title: string; initial: string; placeholder?: string; ok: string; secret: boolean; resolve: (v: string | null) => void }
  | { kind: "confirm"; title: string; body?: string; ok: string; cancel: string; danger: boolean; resolve: (v: boolean) => void }
  | { kind: "tell"; title: string; body?: string; resolve: () => void };

const TEXT_MAX = 120;
const SECRET_MAX = 500;

let show: ((r: Request) => void) | null = null;
/** A question is on screen (or leaving); new ones wait their turn. */
let busy = false;
/** What had focus before the first question opened. */
let opener: HTMLElement | null = null;
const queue: Request[] = [];
const begin = (r: Request) => {
  busy = true;
  opener = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
  show?.(r);
};
const send = (r: Request) => (show && !busy ? begin(r) : queue.push(r));

/** A line of text, or null when cancelled. `secret` hides what's typed and keeps it exactly (a passphrase). */
export const askText = (title: string, opts: { initial?: string; placeholder?: string; ok?: string; secret?: boolean } = {}) =>
  new Promise<string | null>((resolve) => send({ kind: "text", title, initial: opts.initial ?? "", placeholder: opts.placeholder, ok: opts.ok ?? "Save", secret: opts.secret ?? false, resolve }));

/** Yes or no. `cancel` names the no button when no still does something ("Only companies"). */
export const askConfirm = (title: string, opts: { body?: string; ok?: string; cancel?: string; danger?: boolean } = {}) =>
  new Promise<boolean>((resolve) => send({ kind: "confirm", title, body: opts.body, ok: opts.ok ?? "Continue", cancel: opts.cancel ?? "Cancel", danger: opts.danger ?? false, resolve }));

export const tell = (title: string, body?: string) => new Promise<void>((resolve) => send({ kind: "tell", title, body, resolve }));

export function DialogHost() {
  const [req, setReq] = useState<Request | null>(null);
  const [text, setText] = useState("");
  const layer = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLFormElement>(null);
  const leaving = useRef(false);
  const open = req !== null;
  // Each question grows in; the dim layer fades in only when the first one opens.
  useLayoutEffect(() => {
    if (open) void fadeIn(layer.current);
  }, [open]);
  useLayoutEffect(() => {
    if (!req) return;
    stop(card.current);
    void dialogIn(card.current);
  }, [req]);

  useEffect(() => {
    show = (r) => {
      setReq(r);
      if (r.kind === "text") setText(r.initial);
    };
    const waiting = queue.shift();
    if (waiting) begin(waiting);
    return () => {
      show = null;
    };
  }, []);

  const finish = async (answer: boolean) => {
    if (!req || leaving.current) return;
    if (req.kind === "text") req.resolve(answer && text.trim() ? (req.secret ? text : text.trim()) : null);
    else if (req.kind === "confirm") req.resolve(answer);
    else req.resolve();
    let next = queue.shift() ?? null;
    // The last question leaves quicker than it came; a waiting one takes its place at once.
    if (!next) {
      leaving.current = true;
      await Promise.all([dialogOut(card.current), fadeOut(layer.current)]);
      leaving.current = false;
      // One asked while it left comes back in.
      next = queue.shift() ?? null;
      if (next) {
        stop(layer.current);
        void fadeIn(layer.current);
      }
    }
    if (!next) busy = false;
    setReq(next);
    if (next?.kind === "text") setText(next.initial);
  };

  // Escape answers no, Tab stays inside, and focus goes back to what had it once the last question closes.
  useOverlay(card, open, () => void finish(false), true, { opener: open ? opener : null });

  if (!req) return null;
  return (
    <div ref={layer} className="fixed inset-0 z-[90] grid place-items-center overscroll-contain bg-scrim px-4" onMouseDown={() => void finish(false)}>
      <form
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label={req.title}
        tabIndex={-1}
        className="flex w-[400px] max-w-full flex-col gap-4 rounded-2xl bg-panel p-6 shadow-modal outline-none"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // Enter answers from the box or the focused button; Cmd/Ctrl+Enter answers from anywhere in it.
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (req.kind !== "text" || text.trim()) void finish(true);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (req.kind !== "text" || text.trim()) void finish(true);
        }}
      >
        <div className="flex flex-col gap-3">
          <h2 className="text-[16px] font-medium wrap-break-word">{req.title}</h2>
          {"body" in req && req.body ? <p className="whitespace-pre-line text-[13px] text-muted wrap-break-word">{req.body}</p> : null}
          {req.kind === "text" ? <input autoFocus type={req.secret ? "password" : "text"} autoComplete={req.secret ? "off" : undefined} value={text} onChange={(e) => setText(e.target.value)} placeholder={req.placeholder} maxLength={req.secret ? SECRET_MAX : TEXT_MAX} aria-label={req.title} className={inputClass} /> : null}
        </div>
        <div className="flex justify-end gap-2">
          {req.kind !== "tell" ? (
            <Button type="button" variant="ghost" onClick={() => void finish(false)}>
              {req.kind === "confirm" ? req.cancel : "Cancel"}
            </Button>
          ) : null}
          <Button
            type="submit"
            autoFocus={req.kind !== "text"}
            disabled={req.kind === "text" && !text.trim()}
            variant={req.kind === "confirm" && req.danger ? "danger" : "primary"}
          >
            {req.kind === "tell" ? "OK" : req.ok}
          </Button>
        </div>
      </form>
    </div>
  );
}
