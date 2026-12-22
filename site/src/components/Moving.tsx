"use client";

import { ArrowLeft, ArrowRight, Pause, Play, X } from "lucide-react";
import { useEffect, useState } from "react";
import { NEWS } from "@/content";
import { setPaused, usePaused } from "./motion";

// Runs when someone follows a link to one of these ids, or arrives with one in the address.
export function useJump(ids: readonly string[], jump: (i: number) => void) {
  useEffect(() => {
    const to = (hash: string | null | undefined) => { const i = ids.indexOf(hash?.slice(1) ?? ""); if (i >= 0) jump(i); };
    const click = (e: MouseEvent) => to((e.target as Element).closest?.('a[href^="#"]')?.getAttribute("href"));
    to(location.hash);
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  });
}

export function News() {
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false);
  if (shut) return null;
  const n = NEWS[at], move = () => setAt((at + 1) % NEWS.length);
  return (
    <aside className="news" aria-label="News">
      <button type="button" onClick={move} aria-label="Previous news"><ArrowLeft size={17} aria-hidden /></button>
      <p aria-live="polite">{n.text} <a href={n.href}>{n.link}</a></p>
      <button type="button" onClick={move} aria-label="Next news"><ArrowRight size={17} aria-hidden /></button>
      <button type="button" className="shut" onClick={() => setShut(true)} aria-label="Close news"><X size={18} aria-hidden /></button>
    </aside>
  );
}

export function PauseButton() {
  const paused = usePaused();
  return <button type="button" className="pause" onClick={() => setPaused(!paused)}>{paused ? <Play size={15} aria-hidden /> : <Pause size={15} aria-hidden />}{paused ? "Play motion" : "Pause motion"}</button>;
}
