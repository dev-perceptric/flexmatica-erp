"use client";

import { useEffect, useState } from "react";
import { createPortal, flushSync } from "react-dom";

/** Shown on paper only, in place of the page. It's drawn when someone prints, from the button or the keyboard. */
export function Printed({ children }: { children: () => React.ReactNode }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setOn(true));
    const after = () => setOn(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => { window.removeEventListener("beforeprint", before); window.removeEventListener("afterprint", after); };
  }, []);
  return on ? createPortal(<div data-print="">{children()}</div>, document.body) : null;
}
