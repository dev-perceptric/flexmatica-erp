"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { dialogIn, dialogOut, fadeIn, fadeOut, sheetIn, sheetOut, stop } from "@/lib/motion";
import { holdLayer, layerAbove, nextDepth } from "./Floating";
import { X } from "./Icons";
import { IconButton } from "./ui";

// The app's one Modal and one Sheet. Both close on Escape and the X, keep the keyboard inside while they cover the
// page, and hand focus back to where it was when they close. Only the top layer answers Escape, so a menu or a
// question on top closes first, and a modal opened from a sheet closes before it. A Modal with `submit` runs its
// footer's primary button on Enter, and on Cmd/Ctrl+Enter from anywhere in it; a `locked` one stays open while it
// works. When they close themselves (the X, Escape, a click outside) they play their way out first.

const stack: symbol[] = [];
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

type Keys = {
  submit?: () => void;
  locked?: boolean;
  /** Where focus goes back to when it closes, when that's known before it opened (focus has moved by the time it's open). */
  opener?: HTMLElement | null;
};

/** Where a plain Enter belongs to the field, not the dialog: a text area, a button or link, an open list. */
const ownsEnter = (t: HTMLElement | null) => Boolean(t?.closest?.('textarea, button, a[href], select, [contenteditable="true"], [role=listbox], [role=menu]') || t?.getAttribute?.("aria-expanded") === "true");

/** While it plays out it takes no clicks. */
const hold = (el: HTMLElement | null, on: boolean) => {
  if (el) el.style.pointerEvents = on ? "none" : "";
};

/** If the screen is still showing it a moment after it asked to close (it asked something first), it comes back. */
const LINGER = 100;

/**
 * What every layer that covers the page shares: Escape (only the top one), Enter for `submit`, a focus trap when
 * `trap`, and focus handed back when it closes. `onClose` runs on Escape.
 */
export function useOverlay(box: React.RefObject<HTMLElement | null>, on: boolean, onClose: () => void, trap: boolean, keys: Keys = {}) {
  const close = useRef(onClose);
  const extra = useRef(keys);
  const trapped = useRef(trap);
  useLayoutEffect(() => {
    close.current = onClose;
    extra.current = keys;
    trapped.current = trap;
  });
  useEffect(() => {
    if (!on) return;
    const me = Symbol();
    stack.push(me);
    const depth = nextDepth();
    const release = holdLayer(depth);
    const node = box.current;
    const before = extra.current.opener ?? (document.activeElement as HTMLElement | null);
    // Children with autoFocus have taken focus by now; otherwise the box takes it, so Tab starts inside.
    if (trapped.current && box.current && !box.current.contains(document.activeElement)) box.current.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      // A question asked from inside it (askConfirm) answers its own keys.
      if (t && box.current && !box.current.contains(t) && t.closest?.("[role=dialog]")) return;
      if (e.key === "Escape") {
        // An open menu or picker on top closes first.
        if (layerAbove(depth)) return;
        e.preventDefault();
        if (!extra.current.locked) close.current();
      } else if (e.key === "Enter" && extra.current.submit && !e.isComposing && !e.shiftKey && !e.altKey) {
        if (!(e.metaKey || e.ctrlKey) && (ownsEnter(t) || layerAbove(depth))) return;
        e.preventDefault();
        extra.current.submit();
      } else if (e.key === "Tab" && trapped.current && box.current) {
        const all = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
        if (!all.length) {
          e.preventDefault();
          return;
        }
        const first = all[0];
        const last = all[all.length - 1];
        const now = document.activeElement;
        if (e.shiftKey && (now === first || now === box.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && now === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      release();
      document.removeEventListener("keydown", key);
      stack.splice(stack.indexOf(me), 1);
      const now = document.activeElement;
      if (before?.isConnected && (!now || now === document.body || node?.contains(now))) before.focus({ preventScroll: true });
    };
  }, [on, box]);
}

/** Tracks whether a component is still on screen, for work that finishes after it may have gone. */
function useAlive() {
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

/** True below the large breakpoint, where every sheet covers the page over a dim layer. */
const NARROW = "(max-width: 1023px)";
const onNarrow = (l: () => void) => {
  const m = window.matchMedia(NARROW);
  m.addEventListener("change", l);
  return () => m.removeEventListener("change", l);
};
const useNarrow = () =>
  useSyncExternalStore(
    onNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );

/**
 * A dialog: a title and close in the header, the body, and buttons in the footer when given. With `submit`, Enter runs
 * the footer's primary button (a primary or danger `Button`, the last one) unless focus is in a text area, on a button
 * or in an open list; Cmd/Ctrl+Enter runs it from anywhere. A disabled or busy primary does nothing. With `locked`
 * (while it saves), Escape, the X and a click outside don't close it.
 */
export function Modal({ title, onClose, children, footer, wide = false, submit = false, locked = false }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean; submit?: boolean; locked?: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  // Read while it first draws, before a field inside takes focus with autoFocus.
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  const latest = useRef(onClose);
  const leaving = useRef(false);
  const alive = useAlive();
  useLayoutEffect(() => {
    latest.current = onClose;
  });
  useLayoutEffect(() => {
    void fadeIn(layer.current);
    void dialogIn(card.current);
  }, []);
  // Its own ways out (the X, Escape, a click outside) play it out, then close.
  const leave = () => {
    if (leaving.current || locked) return;
    leaving.current = true;
    hold(layer.current, true);
    void Promise.all([dialogOut(card.current), fadeOut(layer.current)]).then(() => {
      latest.current();
      setTimeout(() => {
        if (!alive.current) return;
        leaving.current = false;
        hold(layer.current, false);
        stop(card.current);
        stop(layer.current);
      }, LINGER);
    });
  };
  // Like a form's Enter, it presses the primary button itself, so the button's own disabled state and handler decide.
  const press = () => {
    const all = foot.current?.querySelectorAll<HTMLButtonElement>('button[data-kind="primary"], button[data-kind="danger"]');
    const primary = all?.[all.length - 1];
    if (primary && !primary.disabled && primary.getAttribute("aria-busy") !== "true") primary.click();
  };
  useOverlay(card, true, leave, true, { submit: submit ? press : undefined, locked, opener });
  return (
    <div ref={layer} className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto overscroll-contain bg-scrim px-4 pt-[10vh] pb-6" onMouseDown={leave}>
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        className={`w-full overflow-hidden rounded-2xl bg-panel shadow-modal outline-none ${wide ? "max-w-2xl" : "max-w-md"}`}
      >
        <div className="flex min-h-12 items-center gap-2 border-b border-line py-2 pr-2 pl-5">
          <h2 className="min-w-0 flex-1 text-[15px] font-medium wrap-anywhere">{title}</h2>
          <IconButton label="Close" align="end" disabled={locked} onClick={leave}>
            <X size={15} />
          </IconButton>
        </div>
        <div className="space-y-3 px-5 py-4">{children}</div>
        {footer ? (
          <div ref={foot} className="flex flex-wrap justify-end gap-2 border-t border-line bg-canvas px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * A side panel, 480px or 640px (`wide`). On wide screens it sits in the layout, or over the content when `over`; below
 * that it covers the page over a dim layer (a bottom sheet on phones) and keeps the keyboard inside. With a `title` it
 * draws its own header and close button. It slides out to its edge (down on phones) when it closes. With `resize` its
 * inner edge can be dragged (or moved with the arrow keys) to make it wider or narrower on wide screens.
 */
export function Sheet({ open, onClose, side = "right", label, title, over = false, wide = false, peek = false, look, resize, children }: { open: boolean; onClose: () => void; side?: "left" | "right"; label: string; title?: React.ReactNode; over?: boolean; wide?: boolean | "reader"; peek?: boolean; /** The same panel in the middle of a wide screen, or all of it. Its content stays as it changes. */ look?: "window" | "page"; resize?: SheetResize; children: React.ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const latest = useRef(onClose);
  const leaving = useRef(false);
  const alive = useAlive();
  const narrow = useNarrow();
  // Still drawn while it slides out after `open` turns false.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useLayoutEffect(() => {
    latest.current = onClose;
  });
  // It slides in from its edge when it opens (brand motion, 280ms).
  useLayoutEffect(() => {
    if (!open) return;
    leaving.current = false;
    hold(panel.current, false);
    hold(scrim.current, false);
    stop(panel.current);
    stop(scrim.current);
    void sheetIn(panel.current, side);
    void fadeIn(scrim.current);
  }, [open, side]);
  // Closed from outside: it plays out (unless its own close already did), then goes.
  useEffect(() => {
    if (open || !shown) return;
    let live = true;
    const out = leaving.current ? Promise.resolve() : Promise.all([sheetOut(panel.current, side), fadeOut(scrim.current)]);
    void out.then(() => live && setShown(false));
    return () => {
      live = false;
    };
  }, [open, shown, side]);
  // Its own ways out (the X, Escape, the dim layer) play it out, then close.
  const leave = () => {
    if (leaving.current) return;
    leaving.current = true;
    hold(panel.current, true);
    hold(scrim.current, true);
    void Promise.all([sheetOut(panel.current, side), fadeOut(scrim.current)]).then(() => {
      latest.current();
      setTimeout(() => {
        if (!alive.current || !leaving.current || !panel.current?.isConnected) return;
        leaving.current = false;
        hold(panel.current, false);
        hold(scrim.current, false);
        stop(panel.current);
        stop(scrim.current);
      }, LINGER);
    });
  };
  // A `peek` sheet floats over a list without dimming it on wide screens, so another row can be clicked to swap what
  // it shows; wherever it covers the page over the dim layer, it keeps the keyboard inside.
  const covers = (over && !peek) || narrow || !!look;
  useOverlay(panel, open, leave, covers);
  if (!open && !shown) return null;
  return (
    <>
      <div ref={scrim} className={`fixed inset-0 z-40 bg-scrim ${(over && !peek) || look ? "" : "lg:hidden"}`} onMouseDown={leave} aria-hidden />
      <aside
        ref={panel}
        aria-label={label}
        role={over || narrow ? "dialog" : undefined}
        aria-modal={covers || undefined}
        tabIndex={-1}
        style={resize ? ({ "--sheet-w": `${resize.width}px` } as React.CSSProperties) : undefined}
        className={`fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] w-full flex-col overscroll-contain rounded-t-2xl border-t border-line-strong bg-panel shadow-modal outline-none *:overscroll-contain md:max-h-none md:border-t-0 ${look === "page" ? "md:inset-0 md:rounded-none" : look ? "md:inset-x-0 md:inset-y-[5vh] md:mx-auto md:w-[min(1080px,94vw)] md:overflow-hidden md:rounded-2xl" : `md:inset-x-auto md:inset-y-0 md:max-w-[92vw] md:rounded-none ${resize ? "md:w-[var(--sheet-w)]" : wide === "reader" ? "md:w-[760px]" : wide ? "md:w-[640px]" : "md:w-[480px]"} ${side === "right" ? "md:right-0 md:border-l" : "md:left-0 md:border-r"} ${over ? "" : "lg:static lg:z-auto lg:max-w-none lg:shadow-none"}`}`}
      >
        {resize ? <SheetEdge side={side} label={label} resize={resize} /> : null}
        {title ? (
          <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-line py-2 pr-2 pl-4">
            <h2 className="min-w-0 flex-1 text-[13px] font-medium wrap-anywhere">{title}</h2>
            <IconButton label="Close" align="end" onClick={leave}>
              <X size={15} />
            </IconButton>
          </div>
        ) : null}
        {children}
      </aside>
    </>
  );
}

/** A sheet whose width people drag: the width now, its least and most, and what to do as it moves and when it's let go. */
export type SheetResize = { width: number; min: number; max: number; onResize: (w: number) => void; onDone?: (w: number) => void; reset?: number };

/**
 * The sheet's inner edge: drag it, or focus it and press the arrow keys, to change the width; double-click goes back
 * to the start width. Only on wide screens, where the sheet stands beside the page.
 */
function SheetEdge({ side, label, resize }: { side: "left" | "right"; label: string; resize: SheetResize }) {
  const [dragging, setDragging] = useState(false);
  const latest = useRef(resize);
  useLayoutEffect(() => {
    latest.current = resize;
  });
  const clamp = (w: number) => Math.round(Math.min(latest.current.max, Math.max(latest.current.min, w)));
  const widthAt = (x: number) => clamp(side === "right" ? window.innerWidth - x : x);
  const end = (w: number) => latest.current.onDone?.(w);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`${label} width`}
      aria-valuenow={resize.width}
      aria-valuemin={resize.min}
      aria-valuemax={resize.max}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (dragging) latest.current.onResize(widthAt(e.clientX));
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        setDragging(false);
        end(widthAt(e.clientX));
      }}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => {
        if (latest.current.reset == null) return;
        const w = clamp(latest.current.reset);
        latest.current.onResize(w);
        end(w);
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        const grow = side === "right" ? { ArrowLeft: step, ArrowRight: -step } : { ArrowLeft: -step, ArrowRight: step };
        const d = grow[e.key as keyof typeof grow];
        if (!d) return;
        e.preventDefault();
        const w = clamp(latest.current.width + d);
        latest.current.onResize(w);
        end(w);
      }}
      className={`group/edge absolute inset-y-0 z-10 hidden w-2 cursor-col-resize touch-none outline-none md:block ${side === "right" ? "-left-1" : "-right-1"}`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-[3px] w-0.5 transition-colors duration-[var(--duration-fast)] ${dragging ? "bg-brand" : "group-hover/edge:bg-line-strong group-focus-visible/edge:bg-brand"}`} />
    </div>
  );
}
