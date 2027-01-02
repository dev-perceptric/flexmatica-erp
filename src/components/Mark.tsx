/** The Flexmatica mark: an F folded from a strip of paper. The same drawing as public/site/logo.svg. */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="-9 0 100 100" width={size} height={size} className="shrink-0" aria-hidden="true">
      <path fill="#1b1d1c" d="M0 30h30v70H0z" />
      <path fill="#087a53" d="M30 0h52v30H30zM30 44h36v28H30z" />
      <path fill="#054c34" d="M0 30 30 0v30z" />
    </svg>
  );
}
