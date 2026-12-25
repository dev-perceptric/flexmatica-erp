/** The loading mark: four small squares. `size` is one square's side. */
export function Loader({ size = 6, className = "text-brand" }: { size?: number; className?: string }) {
  return (
    <span className={`loader ${className}`} style={{ "--l": `${size}px` } as React.CSSProperties} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
