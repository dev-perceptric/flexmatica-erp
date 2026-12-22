"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { setPaused, usePaused } from "./motion";

// The block in the main heading whose word keeps changing. Screen readers get one full heading instead.
export function ChangingWord({ words }: { words: string[] }) {
  const paused = usePaused();
  const [at, setAt] = useState(0);
  const [out, setOut] = useState(false);
  useEffect(() => {
    if (paused) return;
    let swap: ReturnType<typeof setTimeout>;
    const every = setInterval(() => {
      setOut(true);
      swap = setTimeout(() => { setAt((n) => (n + 1) % words.length); setOut(false); }, 240);
    }, 2600);
    return () => { clearInterval(every); clearTimeout(swap); };
  }, [paused, words.length]);
  return <span className={`block ${out ? "out" : ""}`} aria-hidden>{words[at]}</span>;
}

// Tabs over one panel. They take turns by themselves until someone points at, focuses or picks one.
export function Tabs({ tabs }: { tabs: { name: string; icon: ReactNode; panel: ReactNode }[] }) {
  const paused = usePaused();
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(true);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const turning = auto && !paused;
  useEffect(() => {
    if (!turning) return;
    const every = setInterval(() => { if (window.innerWidth > 900 && !document.hidden) setAt((n) => (n + 1) % tabs.length); }, 10000);
    return () => clearInterval(every);
  }, [turning, tabs.length]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = (at + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
    setAt(next);
    buttons.current[next]?.focus({ preventScroll: true });
  };
  return (
    <div className={turning ? "auto" : ""} onFocus={() => setAuto(false)}>
      <div className="tabbar">
        <div role="tablist" aria-label="Parts of Flexmatica" onKeyDown={onKey}>
          {tabs.map((t, i) => (
            <button key={t.name} ref={(el) => { buttons.current[i] = el; }} type="button" role="tab" id={`tab-${i}`} aria-controls={`panel-${i}`}
              aria-selected={i === at} tabIndex={i === at ? 0 : -1} onClick={() => { setAuto(false); setAt(i); }}>
              {t.icon}{t.name}
            </button>
          ))}
        </div>
      </div>
      <div className="panels" onPointerOver={() => setAuto(false)}>
        {tabs.map((t, i) => <div key={t.name} role="tabpanel" id={`panel-${i}`} aria-labelledby={`tab-${i}`} inert={i !== at}>{t.panel}</div>)}
      </div>
    </div>
  );
}

export function PauseButton() {
  const paused = usePaused();
  return <button type="button" className="pause" onClick={() => setPaused(!paused)}>{paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}{paused ? "Play motion" : "Pause motion"}</button>;
}

// A row of photos moving slowly past.
export function Strip({ children }: { children: ReactNode }) {
  const paused = usePaused();
  return <div className={`strip ${paused ? "paused" : ""}`}><div>{children}</div></div>;
}

// Adds "tidy" once it has been on screen for a moment, and the mess slides into place. With motion off it starts tidy.
export function Tidy({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const paused = usePaused();
  const [done, setDone] = useState(false);
  const tidy = done || paused;
  useEffect(() => {
    if (tidy) return;
    let wait: ReturnType<typeof setTimeout>;
    const seen = new IntersectionObserver(([e]) => {
      clearTimeout(wait);
      if (e.isIntersecting) wait = setTimeout(() => setDone(true), 1300);
    }, { threshold: 0.6 });
    seen.observe(ref.current!);
    return () => { clearTimeout(wait); seen.disconnect(); };
  }, [tidy]);
  return (
    <div ref={ref} className={`tidybox ${tidy ? "tidy" : ""}`}>
      {children}
      {!paused && <button type="button" className="again" disabled={!done} onClick={() => setDone(false)}>Watch it again</button>}
    </div>
  );
}
