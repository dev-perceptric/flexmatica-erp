"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { popIn } from "@/lib/motion";
import { place, type Placement, type Spot } from "@/lib/place";

export type { Placement } from "@/lib/place";

// The one layer every menu, picker, popover and tooltip opens in. It's drawn above the whole page (a portal on
// <body>, fixed to the screen), so a table, a card, a scrolling panel or a side sheet can never cut it off. It sits
// next to the thing that opened it, flips above or to the other side when there isn't room, stays on screen, and
// follows along when the page scrolls or resizes. Never draw a menu with `absolute top-full` inside a box again.


type Props = {
  /** What it opens from. */
  anchor: React.RefObject<HTMLElement | null>;
  placement?: Placement;
  gap?: number;
  /** Called on a click outside it and its anchor, or on Escape. Leave it out for tooltips. */
  onClose?: () => void;
  /** At least as wide as the anchor; a number also sets a least width in pixels. */
  matchWidth?: boolean | number;
  /** The tallest it grows, in pixels, before it scrolls inside (a picker's list). */
  maxHeight?: number;
  /** Tooltips: never takes clicks. */
  passive?: boolean;
  className?: string;
  style?: React.CSSProperties;
  role?: React.AriaRole;
  id?: string;
  "aria-label"?: string;
  innerRef?: React.RefObject<HTMLDivElement | null>;
  onMouseLeave?: React.MouseEventHandler<HTMLDivElement>;
  children: React.ReactNode;
};

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
const ITEM = '[role^="menuitem"]:not([disabled]):not([aria-disabled="true"])';
const shows = (el: Element) => el.getClientRects().length > 0;
const typing = (el: Element | null) => Boolean(el?.closest?.('input, textarea, select, [contenteditable="true"]'));

/** The rows of a menu that can take focus, in order. */
const itemsOf = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>(ITEM)].filter(shows);

/** Puts focus back on what opened a popup: the anchor, or the trigger inside it (the open one first). */
function refocus(anchor: HTMLElement | null) {
  if (!anchor?.isConnected) return;
  const to = anchor.matches(FOCUSABLE) ? anchor : (anchor.querySelector<HTMLElement>('[aria-expanded="true"]') ?? anchor.querySelector<HTMLElement>(FOCUSABLE));
  to?.focus({ preventScroll: true });
}

/**
 * Menus (`role="menu"`) take the keyboard: the first row takes focus when it opens, Up and Down move round the rows,
 * Home and End go to the first and last, a letter goes to the next row starting with it, and Tab closes it and goes
 * back to its button. Rows show the same fill on keyboard focus as on hover.
 */
function menuKeys(e: React.KeyboardEvent<HTMLDivElement>, box: HTMLElement, close: (() => void) | undefined, anchor: HTMLElement | null) {
  if (e.defaultPrevented || e.nativeEvent.isComposing) return;
  const items = itemsOf(box);
  const now = document.activeElement as HTMLElement | null;
  const at = now ? items.indexOf(now) : -1;
  const go = (i: number) => {
    e.preventDefault();
    items[i]?.focus({ preventScroll: false });
  };
  const inField = typing(e.target as Element);
  if (e.key === "Tab") {
    if (!close) return;
    // Tab steps out of the menu, unless it moves to a control of its own inside (a search box, a row's delete).
    const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(shows);
    const i = now ? all.indexOf(now) : -1;
    const to = i < 0 ? undefined : all[i + (e.shiftKey ? -1 : 1)];
    if (to && !(now?.matches(ITEM) && to.matches(ITEM))) return;
    e.preventDefault();
    close();
    refocus(anchor);
    return;
  }
  if (!items.length) return;
  if (e.key === "ArrowDown") go(at < 0 ? 0 : (at + 1) % items.length);
  else if (e.key === "ArrowUp") go(at < 0 ? items.length - 1 : (at - 1 + items.length) % items.length);
  else if (inField) return;
  else if (e.key === "Home") go(0);
  else if (e.key === "End") go(items.length - 1);
  else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLowerCase();
    for (let n = 1; n <= items.length; n++) {
      const i = (Math.max(at, -1) + n + items.length) % items.length;
      if ((items[i].textContent ?? "").trim().toLowerCase().startsWith(k)) return go(i);
    }
  }
}

export function Floating({ anchor, placement = "bottom-start", gap = 4, onClose, matchWidth, maxHeight, passive, className = "", style, role, id, innerRef, onMouseLeave, children, ...aria }: Props) {
  const own = useRef<HTMLDivElement>(null);
  const box = innerRef ?? own;
  const [spot, setSpot] = useState<Spot | null>(null);
  // Layers opened later sit on top; a click in one of them (a Select inside a popover) isn't a click outside.
  const [depth] = useState(nextDepth);
  const menu = role === "menu";
  // The first time it's placed, it fades in and moves 2px from the side it opened on (brand motion, 120ms). A menu
  // puts focus on its first row then, unless focus is already inside it or someone is typing in a field.
  const shown = spot !== null;
  useEffect(() => {
    if (!shown) return;
    const a = anchor.current?.getBoundingClientRect();
    const b = box.current?.getBoundingClientRect();
    const from = placement.endsWith("-start") && (placement === "right-start" || placement === "left-start") ? "side" : a && b && b.top < a.top ? "above" : "below";
    void popIn(box.current, from);
    const el = box.current;
    const now = document.activeElement;
    if (menu && el && !el.contains(now) && !typing(now)) itemsOf(el)[0]?.focus({ preventScroll: true });
    // Only on first showing; later moves (scroll, resize) don't animate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    const el = box.current;
    const at = anchor.current;
    if (!el || !at) return;
    const update = () => {
      const a = at.getBoundingClientRect();
      // Measured at its natural size, before any height limit.
      const least = matchWidth ? Math.min(Math.max(a.width, typeof matchWidth === "number" ? matchWidth : 0), window.innerWidth - 16) : 0;
      const size = { width: Math.max(el.scrollWidth, least), height: maxHeight ? Math.min(el.scrollHeight, maxHeight) : el.scrollHeight };
      const next = place(a, size, placement, gap, { width: window.innerWidth, height: window.innerHeight });
      if (matchWidth) next.minWidth = least;
      if (maxHeight) next.maxHeight = Math.min(next.maxHeight ?? maxHeight, maxHeight);
      setSpot((s) => (s && s.left === next.left && s.top === next.top && s.maxHeight === next.maxHeight && s.minWidth === next.minWidth ? s : next));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    ro.observe(at);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [anchor, box, placement, gap, matchWidth, maxHeight]);

  useEffect(() => {
    if (passive) return;
    const release = holdLayer(depth, () => Boolean(close.current));
    const down = (e: MouseEvent) => {
      const t = e.target as Element;
      if (box.current?.contains(t) || anchor.current?.contains(t)) return;
      const layer = t.closest?.("[data-floating]") as HTMLElement | null;
      if (layer && Number(layer.dataset.floating) > depth) return;
      close.current?.();
    };
    // Escape closes only the top layer: a picker open in a menu, or a question asked over it, answers first.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !close.current || layerAbove(depth)) return;
      e.preventDefault();
      const inside = box.current?.contains(document.activeElement);
      close.current();
      if (inside) refocus(anchor.current);
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      release();
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [anchor, box, passive, depth]);

  // When it closes with focus inside (a row was picked), focus goes back to what opened it, not to the page.
  useLayoutEffect(() => {
    const el = box.current;
    const from = anchor.current;
    if (passive || !el) return;
    return () => {
      if (el.contains(document.activeElement)) refocus(from);
    };
  }, [anchor, box, passive]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={box}
      id={id}
      data-floating={depth}
      role={role}
      {...aria}
      onMouseLeave={onMouseLeave}
      onKeyDown={menu ? (e) => box.current && menuKeys(e, box.current, close.current, anchor.current) : undefined}
      style={{
        position: "fixed",
        left: spot?.left ?? 0,
        top: spot?.top ?? 0,
        maxHeight: spot?.maxHeight,
        minWidth: spot?.minWidth,
        visibility: spot ? undefined : "hidden",
        overflowY: spot?.maxHeight ? "auto" : undefined,
        pointerEvents: passive ? "none" : undefined,
        ...style,
      }}
      className={`${passive ? "z-[110]" : "z-[100]"} ${menu ? "[&_[role^=menuitem]:focus-visible]:bg-hover" : ""} ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
}
let opened = 0;
/** A number above every layer open so far. Any portal layer (Select's list too) marks itself with it. */
export const nextDepth = () => ++opened;

// Every open layer that answers Escape: menus and pickers here, dialogs and sheets from Overlay.tsx.
const layers: { depth: number; live: () => boolean }[] = [];

/** Marks a layer open at `depth` until the returned function is called; `live` says if it answers Escape now. */
export function holdLayer(depth: number, live: () => boolean = () => true) {
  const layer = { depth, live };
  layers.push(layer);
  return () => {
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
  };
}

/** True when a layer opened after `depth` is still open (a menu, picker or dialog on top), so this one lets Escape be. */
export function layerAbove(depth: number) {
  if (layers.some((l) => l.depth > depth && l.live())) return true;
  if (typeof document === "undefined") return false;
  return [...document.querySelectorAll<HTMLElement>('[data-floating]:not([role="tooltip"])')].some((el) => Number(el.dataset.floating) > depth);
}

/** Hover and keyboard-focus state for a tooltip; spread `handlers` on the element. Touch shows nothing; a press hides it. */
export function useTip(delay = 300) {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  const handlers = {
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType === "touch") return;
      clear();
      timer.current = setTimeout(() => setOn(true), delay);
    },
    onPointerLeave: () => (clear(), setOn(false)),
    onPointerDown: () => (clear(), setOn(false)),
    onFocus: (e: React.FocusEvent) => e.currentTarget.matches(":focus-visible") && setOn(true),
    onBlur: () => (clear(), setOn(false)),
  };
  return { on, handlers };
}

/** A tooltip: dark glass, small text, above everything. */
export function Tip({ anchor, text, placement = "bottom", wrap = false, className }: { anchor: React.RefObject<HTMLElement | null>; text: React.ReactNode; placement?: Placement; wrap?: boolean; className?: string }) {
  return (
    <Floating anchor={anchor} placement={placement} gap={6} passive role="tooltip" className={className ?? `rounded-md bg-solid px-2 py-1 text-[12px] leading-normal font-normal text-inverted ${wrap ? "w-64 leading-snug whitespace-normal" : "max-w-[min(20rem,calc(100vw-16px))] wrap-break-word"}`}>
      {text}
    </Floating>
  );
}

/**
 * For a popup that opens from the box it's written in: put `<span ref={mark} hidden />` inside that box and pass
 * `anchor`. The box (usually the trigger's wrapper) is the anchor, so clicking the trigger again doesn't count as outside.
 */
export function useParentAnchor() {
  const mark = useRef<HTMLSpanElement>(null);
  const anchor = useMemo(
    () =>
      ({
        get current() {
          return mark.current?.parentElement ?? null;
        },
      }) as React.RefObject<HTMLElement | null>,
    [],
  );
  return { mark, anchor };
}

/** A tooltip for the element it's written in: drop it inside any button or row. */
export function HoverTip({ text, placement = "bottom", wrap, delay = 300, className }: { text: React.ReactNode; placement?: Placement; wrap?: boolean; delay?: number; className?: string }) {
  const { mark, anchor } = useParentAnchor();
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = mark.current?.parentElement;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const enter = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      clearTimeout(t);
      t = setTimeout(() => setOn(true), delay);
    };
    const leave = () => (clearTimeout(t), setOn(false));
    const focus = () => el.matches(":focus-visible") && setOn(true);
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerdown", leave);
    el.addEventListener("focus", focus);
    el.addEventListener("blur", leave);
    return () => {
      clearTimeout(t);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerdown", leave);
      el.removeEventListener("focus", focus);
      el.removeEventListener("blur", leave);
    };
  }, [mark, delay]);
  return (
    <>
      <span ref={mark} hidden />
      {on ? <Tip anchor={anchor} text={text} placement={placement} wrap={wrap} className={className} /> : null}
    </>
  );
}

/** A popup that opens from the box it's written in (a `relative` wrapper around its trigger). */
export function FloatingHere(props: Omit<Props, "anchor">) {
  const { mark, anchor } = useParentAnchor();
  return (
    <>
      <span ref={mark} hidden />
      <Floating anchor={anchor} {...props} />
    </>
  );
}

/** Draws its children on <body>, above every box: for popups that place themselves with `position: fixed`. */
export function OnTop({ children }: { children: React.ReactNode }) {
  return typeof document === "undefined" ? null : createPortal(children, document.body);
}
