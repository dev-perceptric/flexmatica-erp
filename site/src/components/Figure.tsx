"use client";

import { useEffect, useRef } from "react";
import { usePaused } from "./motion";

// "fit" and "racks" are Flexmatica's own (drawings/figures.js). The rest come with the Hairline library.
type Name = "fit" | "racks" | "slow" | "drawer" | "settle" | "format" | "elevator";
type Playing = { play: (on: boolean) => void; destroy: () => void };

async function start(name: Name, el: HTMLElement): Promise<() => Playing> {
  if (name === "fit" || name === "racks") {
    const [{ default: FIGS }, { default: HL }] = await Promise.all([import("@/drawings/figures.js"), import("@/drawings/hairline.js")]);
    return () => {
      const hl = HL as any, fig = (FIGS as any)[name];
      hl.inject(document);
      const svg = hl.mk("svg", { viewBox: "0 0 400 320", focusable: "false" }, el);
      const drawn = fig.mount({ stage: el, svg, read: { textContent: "" } }, fig.range[1]);
      let tour: { stop: () => void } | null = null;
      return {
        play(on) { if (on) tour ??= hl.tour(el, fig.tour); else { tour?.stop(); tour = null; } },
        destroy() { tour?.stop(); drawn.destroy(); },
      };
    };
  }
  const lib = await import("@lucasmarkes/hairline");
  return () => {
    const fig = lib[name](el, { theme: "light", intensity: 0.6 });
    return { play: (on) => fig.update({ play: on }), destroy: () => fig.destroy() };
  };
}

// A line drawing. It loads just before it's seen, plays by itself, follows the pointer, and rests when motion is paused.
// Decoration only, so screen readers and the Tab key skip it.
export function Figure({ name, className = "" }: { name: Name; className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const fig = useRef<Playing | null>(null);
  const paused = usePaused();
  const still = useRef(paused);

  useEffect(() => { still.current = paused; fig.current?.play(!paused); }, [paused]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let gone = false;
    const seen = new IntersectionObserver(async (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      const draw = await start(name, el);
      if (gone) return;
      fig.current = draw();
      fig.current.play(!still.current);
    }, { rootMargin: "300px 0px" });
    seen.observe(el);
    return () => {
      gone = true;
      seen.disconnect();
      fig.current?.destroy();
      fig.current = null;
      el.replaceChildren();
    };
  }, [name]);

  return <div ref={stage} data-hairline={name} aria-hidden tabIndex={-1} className={`fg ${className}`} />;
}
