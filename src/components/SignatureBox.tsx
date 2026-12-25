"use client";

import "@fontsource/caveat/400.css";
import "@fontsource/dancing-script/400.css";
import "@fontsource/mrs-saint-delafield/400.css";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { Pencil, TypeIcon } from "./Icons";
import { Button, Segmented } from "./ui";

// A signature typed in one of three hands or drawn, from Omniscient, our own CRM. Either way it becomes a small picture.

const HANDS = [
  { id: "classic", label: "Classic", family: '"Mrs Saint Delafield"', scale: 1.45 },
  { id: "flowing", label: "Flowing", family: '"Dancing Script"', scale: 1 },
  { id: "hand", label: "Handwritten", family: '"Caveat"', scale: 1.12 },
] as const;
type Hand = (typeof HANDS)[number];
export type Marks = { mark: string; initials: string };
const MOST = 60_000;
const INK = "#1a1a1a";
export const initialsOf = (name: string) => name.trim().split(/\s+/).filter(Boolean).map((w) => [...w][0]!.toUpperCase()).slice(0, 3).join("");

/** A canvas as a PNG, cropped to its ink and made smaller until it's light. */
function toPng(src: HTMLCanvasElement): string | null {
  const g = src.getContext("2d");
  if (!g || !src.width || !src.height) return null;
  const { data, width, height } = g.getImageData(0, 0, src.width, src.height);
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3]! > 8) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x1 < 0) return null;
  [x0, y0, x1, y1] = [Math.max(0, x0 - 4), Math.max(0, y0 - 4), Math.min(width - 1, x1 + 4), Math.min(height - 1, y1 + 4)];
  for (let scale = Math.min(1, 700 / (x1 - x0 + 1)); scale > 0.05; scale *= 0.75) {
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round((x1 - x0 + 1) * scale));
    out.height = Math.max(1, Math.round((y1 - y0 + 1) * scale));
    out.getContext("2d")!.drawImage(src, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, out.width, out.height);
    const png = out.toDataURL("image/png");
    if (png.length <= MOST) return png;
  }
  return null;
}

async function typedPng(text: string, hand: Hand): Promise<string | null> {
  const size = Math.round(72 * hand.scale);
  const font = `${size}px ${hand.family}, cursive`;
  // A slow font must not hold up signing: after three seconds the browser's own hand is used.
  await Promise.race([document.fonts.load(font, text).catch(() => []), new Promise((r) => setTimeout(r, 3000))]);
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  g.font = font;
  c.width = Math.ceil(g.measureText(text).width) + size * 2;
  c.height = size * 3;
  g.font = font;
  g.fillStyle = INK;
  g.fillText(text, size, size * 1.8);
  return toPng(c);
}

export type SignatureHandle = { make: () => Promise<Marks | null> };

/** `onChange` hears the picture as it changes. `ref.make()` gives the one for right now. */
export function SignatureBox({ name, disabled = false, onChange, ref }: { name: string; disabled?: boolean; onChange: (m: Marks | null) => void; ref?: React.Ref<SignatureHandle> }) {
  const [mode, setMode] = useState<"type" | "draw">("type");
  const [hand, setHand] = useState<Hand>(HANDS[0]);
  const pad = useRef<HTMLCanvasElement>(null);
  const tell = useRef(onChange);
  useEffect(() => {
    tell.current = onChange;
  });
  const clean = name.replace(/\s+/g, " ").trim();
  const make = async (): Promise<Marks | null> => {
    if (clean.length < 2) return null;
    const mark = mode === "type" ? await typedPng(clean, hand) : pad.current ? toPng(pad.current) : null;
    const initials = mark ? await typedPng(initialsOf(clean), hand) : null;
    return mark && initials ? { mark, initials } : null;
  };
  useImperativeHandle(ref, () => ({ make }));
  const latest = useRef(make);
  useEffect(() => {
    latest.current = make;
  });
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => void latest.current().then((m) => live && tell.current(m)), 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [clean, hand, mode]);
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3">
      <legend className="sr-only">Signature</legend>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={mode} onChange={setMode} options={[{ value: "type", label: "Typed", icon: <TypeIcon /> }, { value: "draw", label: "Drawn", icon: <Pencil /> }]} />
        {mode === "draw" ? (
          <Button variant="plain" className="ml-auto" onClick={() => { const c = pad.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); onChange(null); }}>
            Clear
          </Button>
        ) : null}
      </div>
      {mode === "type" ? (
        <div role="radiogroup" aria-label="Signature style" className="grid gap-2 sm:grid-cols-3">
          {HANDS.map((h) => (
            <button key={h.id} type="button" role="radio" aria-checked={h.id === hand.id} aria-label={h.label} onClick={() => setHand(h)} className={`flex min-h-18 items-center justify-center rounded-lg px-3 py-2 text-center leading-tight wrap-anywhere transition-shadow duration-[var(--duration-fast)] ${h.id === hand.id ? "shadow-[0_0_0_2px_var(--b-primary,var(--accent-9))]" : "shadow-input hover:shadow-outline-hover"}`} style={{ fontFamily: `${h.family}, cursive`, fontSize: 24 * h.scale }}>
              {clean || <span className="text-faint">Signature</span>}
            </button>
          ))}
        </div>
      ) : (
        <Pad canvas={pad} onDone={() => void make().then(onChange)} />
      )}
    </fieldset>
  );
}

function Pad({ canvas, onDone }: { canvas: React.RefObject<HTMLCanvasElement | null>; onDone: () => void }) {
  const last = useRef<[number, number] | null>(null);
  // As many dots as the screen has, set before the first stroke.
  const ready = (c: HTMLCanvasElement) => {
    if (c.dataset.ready) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(c.clientWidth * ratio);
    c.height = Math.round(c.clientHeight * ratio);
    c.dataset.ready = "1";
  };
  const at = (c: HTMLCanvasElement, e: { clientX: number; clientY: number }): [number, number] => {
    const r = c.getBoundingClientRect();
    return [(e.clientX - r.left) * (c.width / r.width), (e.clientY - r.top) * (c.height / r.height)];
  };
  const line = (c: HTMLCanvasElement, to: [number, number]) => {
    const g = c.getContext("2d")!;
    g.lineWidth = 2.6 * (c.width / c.clientWidth);
    g.lineCap = g.lineJoin = "round";
    g.strokeStyle = INK;
    g.beginPath();
    g.moveTo(...last.current!);
    g.lineTo(...to);
    g.stroke();
    last.current = to;
  };
  return (
    <canvas
      ref={canvas}
      aria-label="Signature drawing area"
      className="block h-40 w-full cursor-crosshair touch-none rounded-lg bg-panel shadow-input"
      onPointerDown={(e) => { const c = e.currentTarget; ready(c); c.setPointerCapture(e.pointerId); last.current = at(c, e); line(c, last.current); }}
      onPointerMove={(e) => { if (last.current) for (const p of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) line(e.currentTarget, at(e.currentTarget, p)); }}
      onPointerUp={() => { last.current = null; onDone(); }}
      onPointerCancel={() => { last.current = null; }}
    />
  );
}
