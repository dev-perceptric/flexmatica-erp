"use client";

import { plainError } from "@/lib/plainError";
export { plainError };

// Calls that try again. A hiccup (timeout, network, busy, 5xx, 429) is tried again
// on its own with growing waits; what's left is thrown as one short line.

export class Failed extends Error {
  retry: boolean;
  constructor(message: string, retry: boolean) {
    super(message);
    this.retry = retry;
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const isHiccup = (m: string) => /fetch|network|timeout|timed out|5\d\d|429|busy|rate|overloaded|unavailable|ECONNRESET|socket/i.test(m);

/**
 * A Supabase call (or anything that answers { error }) tried again after a hiccup with growing waits: 3 tries. Returns
 * the last answer, so the caller decides what to say.
 */
export async function withRetry<T extends { error: { message: string } | null }>(fn: () => PromiseLike<T>, tries = 3): Promise<T> {
  let last: T | null = null;
  for (let i = 0; i < tries; i++) {
    try {
      last = await fn();
    } catch (e) {
      last = { error: { message: e instanceof Error ? e.message : String(e) } } as T;
    }
    if (!last.error || !isHiccup(last.error.message) || i === tries - 1) return last;
    await wait(500 * 2 ** i);
  }
  return last!;
}

/** fetch with retries; returns the JSON answer or throws Failed with the server's message. */
export async function call<T = Record<string, unknown>>(path: string, init: RequestInit, tries = 3): Promise<T> {
  for (let i = 0; ; i++) {
    let res: Response | null = null;
    try {
      res = await fetch(path, { ...init, signal: AbortSignal.timeout(110_000) });
    } catch {
      if (i < tries - 1) {
        await wait(600 * 2 ** i);
        continue;
      }
      throw new Failed("Couldn't reach the server", true);
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data as T;
    const hiccup = res.status === 429 || res.status >= 500;
    if (hiccup && i < tries - 1) {
      await wait(600 * 2 ** i);
      continue;
    }
    // Only our own short sentences reach people; anything technical becomes one plain line.
    throw new Failed(plainError((data as { error?: string }).error ?? "", hiccup ? "The server is busy. Try again in a moment." : "Something went wrong. Try again."), hiccup);
  }
}
