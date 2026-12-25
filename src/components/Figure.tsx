"use client";

import { Basket, Dish, Drawer, Format, Loupe, Padlock, Plot, Plug, Query, Rail, Settle } from "@lucasmarkes/hairline/react";
import { useEffect, useState } from "react";

// The line figures on empty screens (docs/logic.md, section 13).
const FIGURES = { basket: Basket, dish: Dish, drawer: Drawer, format: Format, loupe: Loupe, padlock: Padlock, plot: Plot, plug: Plug, query: Query, rail: Rail, settle: Settle };
export type FigureName = keyof typeof FIGURES;
/** How long a figure shows what it does before it waits for the pointer. */
const SHOW = 5000;

export function Figure({ name, className = "" }: { name: FigureName; className?: string }) {
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setPlaying(false), SHOW);
    return () => clearTimeout(t);
  }, []);
  const Drawn = FIGURES[name];
  return (
    <div aria-hidden className={`hairline ${className}`}>
      <Drawn theme="light" intensity={0.6} play={playing} />
    </div>
  );
}
