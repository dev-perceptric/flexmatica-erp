"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

/** The record open beside a list. A link can open one: /people?open=<id>. */
export function useOpened(): [string | null, (id: string | null) => void] {
  const asked = useSearchParams().get("open");
  const [open, setOpen] = useState(asked);
  const [was, setWas] = useState(asked);
  if (asked !== was) {
    setWas(asked);
    if (asked) setOpen(asked);
  }
  const put = (id: string | null) => {
    setOpen(id);
    const url = new URL(window.location.href);
    if (url.searchParams.has("open") && url.searchParams.get("open") !== id) {
      url.searchParams.delete("open");
      // Without a state of its own, so the page hears of it and the same link opens it again.
      window.history.replaceState(null, "", url);
    }
  };
  return [open, put];
}
