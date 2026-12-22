"use client";

import { MessageSquareText, Package, ShoppingCart, SlidersHorizontal, Sparkles, UserCog, Users, type LucideIcon } from "lucide-react";
import { usePaused } from "./motion";

// The big cube at the top of the page: one system made of blocks. A few blocks slide out and back in turn.
const U = 74, C = Math.cos(Math.PI / 6);
const at = (x: number, y: number, z: number) => [(x - y) * C * U, ((x + y) / 2 - z) * U];
type Block = { x: number; y: number; z: number; w: number; d: number; go?: [number, number, number]; wait?: number; tone?: "hot" | "ink"; left?: LucideIcon; right?: LucideIcon; top?: LucideIcon };
// Drawn back to front. w runs down to the right, d runs down to the left.
const BLOCKS: Block[] = [
  { x: 0, y: 0, z: 0, w: 2, d: 1 }, { x: 0, y: 1, z: 0, w: 1, d: 2, left: Users }, { x: 1, y: 1, z: 0, w: 1, d: 1 }, { x: 2, y: 0, z: 0, w: 1, d: 2, right: UserCog }, { x: 1, y: 2, z: 0, w: 2, d: 1, go: [0, .55, 0], wait: 2 },
  { x: 0, y: 0, z: 1, w: 1, d: 2 }, { x: 1, y: 0, z: 1, w: 2, d: 1 }, { x: 1, y: 1, z: 1, w: 1, d: 1 }, { x: 0, y: 2, z: 1, w: 2, d: 1, left: ShoppingCart }, { x: 2, y: 1, z: 1, w: 1, d: 2, go: [.6, 0, 0], wait: 4, tone: "hot", right: Package },
  { x: 0, y: 0, z: 2, w: 2, d: 1 }, { x: 0, y: 1, z: 2, w: 1, d: 2, left: MessageSquareText }, { x: 1, y: 1, z: 2, w: 1, d: 1, go: [0, 0, .5], wait: 0, tone: "ink", top: Sparkles }, { x: 2, y: 0, z: 2, w: 1, d: 2 }, { x: 1, y: 2, z: 2, w: 2, d: 1, left: SlidersHorizontal },
];
const pts = (...p: number[][]) => p.map((q) => q.map((n) => n.toFixed(1)).join()).join(" ");

export function Cube() {
  const paused = usePaused();
  return (
    <svg viewBox="-215 -245 430 500" className={`cube ${paused ? "paused" : ""}`} aria-hidden>
      {BLOCKS.map((b, i) => {
        const { x, y, z, w, d } = b, X = x + w, Y = y + d, Z = z + 1;
        const go = b.go && at(...b.go);
        const icon = (I: LucideIcon | undefined, side: string, [px, py]: number[], m: string) => I && <g className={side} transform={`translate(${px.toFixed(1)} ${py.toFixed(1)}) matrix(${m}) translate(-15 -15)`}><I width={30} height={30} strokeWidth={1.8} /></g>;
        return (
          <g key={i} className={`${b.tone ?? ""} ${go ? "goes" : ""}`} style={go ? { "--dx": `${go[0]}px`, "--dy": `${go[1]}px`, animationDelay: `${b.wait}s` } as React.CSSProperties : undefined}>
            <polygon className="t" points={pts(at(x, y, Z), at(X, y, Z), at(X, Y, Z), at(x, Y, Z))} />
            <polygon className="l" points={pts(at(x, Y, Z), at(X, Y, Z), at(X, Y, z), at(x, Y, z))} />
            <polygon className="r" points={pts(at(X, y, Z), at(X, Y, Z), at(X, Y, z), at(X, y, z))} />
            {icon(b.left, "il", at(x + w / 2, Y, z + .5), `${C} .5 0 1 0 0`)}
            {icon(b.right, "ir", at(X, y + d / 2, z + .5), `${C} -.5 0 1 0 0`)}
            {icon(b.top, "it", at(x + w / 2, y + d / 2, Z), `${C} .5 ${-C} .5 0 0`)}
          </g>
        );
      })}
    </svg>
  );
}
