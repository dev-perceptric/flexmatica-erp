"use client";

import { useEffect, useState } from "react";
import { useApp } from "../ui";
import { useRichPlace } from "./place";

// Pictures in a text are files of its task or page. They're fetched like any other row, so whoever can't open it can't open them, and
// shown only as JPEG, whatever the file says it is.

const shown = new Map<string, string>();
const asJpeg = (data: string) => URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/jpeg" }));
/** Shows a picture right away, before or without being saved. */
export const keepPicture = (id: string, data: string) => { if (!shown.has(id)) shown.set(id, asJpeg(data)); };

const LOOK = "block max-h-[480px] max-w-full rounded-md border border-line-light";
export function RichPicture({ file, alt }: { file: string; alt: string }) {
  const { open } = useRichPlace();
  // eslint-disable-next-line @next/next/no-img-element
  return open ? <img src={open.file(file)} alt={alt} className={LOOK} /> : <Fetched file={file} alt={alt} />;
}

function Fetched({ file, alt }: { file: string; alt: string }) {
  const { sb } = useApp();
  const { files } = useRichPlace();
  const [src, setSrc] = useState<string | null | undefined>(() => shown.get(file));
  useEffect(() => {
    if (src !== undefined) return;
    let live = true;
    void sb.from(files).select("data").eq("id", file).maybeSingle().then(({ data }) => {
      if (data) keepPicture(file, (data as { data: string }).data);
      if (live) setSrc(shown.get(file) ?? null);
    });
    return () => { live = false; };
  }, [sb, files, file, src]);
  if (src === null) return <span className="inline-block rounded-md bg-canvas px-3 py-2 text-[12px] text-muted">Picture not available</span>;
  if (!src) return <span className="block h-32 w-full animate-pulse rounded-md bg-canvas" aria-label="Loading picture" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={LOOK} />;
}
