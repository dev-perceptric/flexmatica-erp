/** The Flexmatica mark. */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center bg-solid font-semibold text-inverted [clip-path:var(--cut,none)]" style={{ "--cut-by": `${Math.round(size * 0.24)}px`, width: size, height: size, fontSize: size * 0.55 } as React.CSSProperties} aria-hidden="true">
      F
    </span>
  );
}
