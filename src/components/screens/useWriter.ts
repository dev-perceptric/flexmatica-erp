"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Slide } from "@/lib/proposal";
import { sizeAll, upTo, type News } from "@/lib/writing";

type Read = Extract<News, { t: "read" }>;
/** A run while it's being watched. */
export type Live = { run: string | null; kind: "build" | "change"; reads: Read[]; website: boolean; thoughts: string[]; again: boolean; state: "running" | "done" | "stopped" | "failed"; error: string; end: Extract<News, { t: "done" }> | null; started: number; seconds: number };
export type Ask = { kind: "build" | "change"; template?: string; guide?: string; brief: { goals?: string; notes?: string } | { ask: string } };

/** Starts a run on the server and follows it. `view` is what's on the slides at this moment: words arrive in bursts and
 *  appear at a steady pace. The writing itself doesn't need this page to stay open. */
export function useWriter(quote: string, token: string) {
  const [live, setLive] = useState<Live | null>(null);
  const [view, setView] = useState<Slide[]>([]);
  const target = useRef<Slide[]>([]);
  const ended = useRef<Partial<Live> | null>(null);
  const seen = useRef(0);
  const frame = useRef(0);
  const reader = useRef<AbortController | null>(null);

  // One frame of words: faster when more is waiting but never too fast to follow, and the end only once everything shows.
  const step = useRef<() => void>(() => {});
  const next = useCallback(() => { frame.current = requestAnimationFrame(() => step.current()); }, []);
  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    step.current = () => {
      const all = sizeAll(target.current);
      const waiting = all - seen.current;
      if (waiting > 0) {
        seen.current = calm.matches || document.hidden ? all : Math.min(all, seen.current + Math.min(ended.current ? 24 : 12, Math.max(3, waiting * 0.035)));
        setView(upTo(target.current, seen.current));
      }
      const end = ended.current;
      if (end && seen.current >= all) {
        ended.current = null;
        setView(target.current);
        setLive((l) => l && { ...l, ...end, seconds: Math.round((Date.now() - l.started) / 1000) });
        return;
      }
      next();
    };
    return () => { cancelAnimationFrame(frame.current); reader.current?.abort(); };
  }, [next]);

  const start = useCallback(async (ask: Ask) => {
    cancelAnimationFrame(frame.current);
    target.current = [];
    ended.current = null;
    seen.current = 0;
    setView([]);
    setLive({ run: null, kind: ask.kind, reads: [], website: false, thoughts: [], again: false, state: "running", error: "", end: null, started: Date.now(), seconds: 0 });
    const cut = (reader.current = new AbortController());
    const failed = (error: string) => { target.current = []; ended.current = { state: "failed", error }; };
    const on = (n: News) => {
      if (n.t === "slide") { target.current = [...target.current.slice(0, n.i), n.slide, ...target.current.slice(n.i + 1)]; return; }
      if (n.t === "done") { target.current = n.slides; ended.current = { state: "done", end: n }; return; }
      if (n.t === "stopped") { target.current = n.slides; seen.current = Infinity; ended.current = { state: "stopped" }; return; }
      if (n.t === "failed") return failed(n.error);
      if (n.t === "again") { target.current = []; seen.current = 0; setView([]); }
      setLive((l) => l && (n.t === "start" ? { ...l, run: n.run } : n.t === "read" ? { ...l, reads: [...l.reads, n], website: n.what === "website" ? false : l.website } : n.t === "website" ? { ...l, website: true } : n.t === "thinking" ? { ...l, thoughts: [...l.thoughts, n.title] } : n.t === "again" ? { ...l, again: true, thoughts: [] } : l));
    };
    next();
    try {
      const res = await fetch("/api/proposals", { method: "POST", signal: cut.signal, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ quote, ...ask }) });
      if (!res.ok || !res.body) return failed(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "The proposal could not be written. Please try again.");
      const from = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "", over = false;
      for (;;) {
        const { done, value } = await from.read();
        if (done) break;
        const lines = (rest + value).split("\n");
        rest = lines.pop()!;
        for (const l of lines) {
          const n = JSON.parse(l) as News;
          over ||= n.t === "done" || n.t === "stopped" || n.t === "failed";
          on(n);
        }
      }
      // The connection ended before the work did: it goes on without us, and the saved result shows when it's there.
      if (!over) { cancelAnimationFrame(frame.current); setLive(null); }
    } catch {
      if (!cut.signal.aborted) { cancelAnimationFrame(frame.current); setLive(null); }
    }
  }, [next, quote, token]);

  const run = live?.run;
  const stop = useCallback(async () => {
    if (run) await fetch("/api/proposals", { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ run }) }).catch(() => null);
  }, [run, token]);
  return { live, view, start, stop, clear: useCallback(() => setLive(null), []) };
}
