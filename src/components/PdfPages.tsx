"use client";

import { useEffect, useRef, useState } from "react";
import type { PageSize } from "@/lib/contracts/place";
import { ErrorNote } from "./ui";

// A PDF's pages drawn in the browser with pdf.js, from Omniscient, our own CRM. Each page is as wide as its column and has
// a layer on top for fields. A page is drawn when it comes near the screen, so a long contract opens quickly.

type Doc = { getPage: (n: number) => Promise<PdfPage>; loadingTask: { destroy: () => Promise<void> } };
type PdfPage = { getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: { canvas: HTMLCanvasElement; viewport: unknown; transform?: number[] }) => { promise: Promise<void>; cancel: () => void } };
export const toBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** `load` gives the file as base64, or null. A new `id` is a new file. */
export function PdfPages({ id, load, sizes, overlay }: { id: string; load: () => Promise<string | null>; sizes: PageSize[]; overlay?: (page: number, scale: number) => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [failed, setFailed] = useState(false);
  const get = useRef(load);
  useEffect(() => {
    get.current = load;
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let live = true;
    let made: Doc | null = null;
    void (async () => {
      const [data, { getDocumentProxy }] = await Promise.all([get.current(), import("unpdf")]);
      if (!data) throw new Error("missing");
      made = (await getDocumentProxy(toBytes(data))) as unknown as Doc;
      if (live) setDoc(made);
      else void made.loadingTask.destroy();
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (made) void made.loadingTask.destroy();
    };
  }, [id]);
  return (
    <div ref={box} className="flex w-full min-w-0 flex-col items-center gap-4">
      {failed ? <ErrorNote message="The contract could not be opened. Please try again." /> : null}
      {width ? sizes.map((size, i) => <Page key={i} doc={doc} n={i + 1} size={size} scale={Math.min(1.5, width / size.width)} overlay={overlay} />) : null}
    </div>
  );
}

function Page({ doc, n, size, scale, overlay }: { doc: Doc | null; n: number; size: PageSize; scale: number; overlay?: (page: number, scale: number) => React.ReactNode }) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [w, h] = [Math.round(size.width * scale), Math.round(size.height * scale)];
  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!doc || !near) return;
    let task: { promise: Promise<void>; cancel: () => void } | null = null;
    let live = true;
    void doc.getPage(n).then((page) => {
      const c = canvas.current;
      if (!live || !c) return;
      // Sharp on every screen, and sharp still when a phone zooms in.
      const ratio = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
      const viewport = page.getViewport({ scale });
      c.width = Math.floor(viewport.width * ratio);
      c.height = Math.floor(viewport.height * ratio);
      task = page.render({ canvas: c, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
      task.promise.then(() => live && setDrawn(true), () => {});
    });
    return () => {
      live = false;
      task?.cancel();
    };
  }, [doc, near, n, scale]);
  return (
    <div ref={holder} data-page={n} data-drawn={drawn || undefined} className="relative shrink-0 bg-white shadow-card" style={{ width: w, height: h }}>
      <canvas ref={canvas} role="img" aria-label={`Contract page ${n}`} className="absolute inset-0" style={{ width: w, height: h }} />
      {overlay ? <div className="absolute inset-0">{overlay(n, scale)}</div> : null}
    </div>
  );
}
