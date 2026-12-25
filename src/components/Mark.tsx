/** The Flexmatica mark. */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center rounded-sm bg-solid font-semibold text-inverted" style={{ width: size, height: size, fontSize: size * 0.6 }} aria-hidden="true">
      F
    </span>
  );
}
