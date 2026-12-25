/** The page to open after signing in: only ever one of our own, whatever the link says. */
export function nextPage(): string {
  const next = new URL(new URLSearchParams(window.location.search).get("next") ?? "/", window.location.origin);
  return next.origin === window.location.origin ? next.pathname + next.search : "/";
}
