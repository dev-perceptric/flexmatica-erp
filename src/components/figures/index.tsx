"use client";

import { useEffect, useRef } from "react";
import type { Answer, Draw, Drawn } from "./kit";
import { clients } from "./clients";
import { months } from "./months";
import { office } from "./office";
import { parcels } from "./parcels";
import { reader } from "./reader";
import { roles } from "./roles";
import { signed } from "./signed";
import { table } from "./table";
import { week } from "./week";

const FIGURES = { clients, months, office, parcels, reader, roles, signed, table, week } satisfies Record<string, Draw>;
export type SetupFigureName = keyof typeof FIGURES;

/** One of our own line figures. It moves with the answers so far, and with the pointer. */
export function SetupFigure({ name, answer, className = "" }: { name: SetupFigureName; answer: Answer; className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drawn = useRef<Drawn | null>(null);
  const key = JSON.stringify(answer);
  const latest = useRef(answer);
  useEffect(() => {
    latest.current = JSON.parse(key) as Answer;
    drawn.current?.set(latest.current);
  }, [key]);
  useEffect(() => {
    const d = FIGURES[name](stage.current!, svg.current!, latest.current);
    drawn.current = d;
    return () => {
      drawn.current = null;
      d.destroy();
    };
  }, [name]);
  return (
    <div ref={stage} aria-hidden="true" data-setup-figure={name} className={`figure ${className}`}>
      <svg ref={svg} viewBox="0 0 400 320" />
    </div>
  );
}
