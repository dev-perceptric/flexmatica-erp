// The script agencies put in their website, run in a page that's only as real as it needs: a list of elements and one observer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { EMBED } from "../src/lib/forms/embed.ts";

type El = { src: string; style: Record<string, string>; firstChild: El | null; getAttribute: (k: string) => string; setAttribute: () => void; appendChild: (x: El) => void };
function page(path: string) {
  const el = (key = ""): El => ({ src: "", style: {}, firstChild: null, getAttribute: () => key, setAttribute: () => {}, appendChild(x) { this.firstChild = x; } });
  let places: El[] = [];
  let seen = () => {};
  const kept = new Map<string, string>();
  const location = { origin: "https://agency.test", pathname: path, search: "" };
  const document = {
    currentScript: { src: "https://app.test/forms.js" }, referrer: "https://www.google.com/", readyState: "complete", documentElement: {},
    querySelectorAll: (q: string) => (q.includes("data-flexmatica-form") ? places : []), createElement: () => el(), addEventListener: () => {},
  };
  const window: Record<string, unknown> = {
    document, location, URL, URLSearchParams, addEventListener: () => {}, requestAnimationFrame: (f: () => void) => f(), sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) },
    MutationObserver: class { constructor(f: () => void) { seen = f; } observe() {} },
  };
  window.window = window;
  return {
    load: () => runInNewContext(EMBED, window),
    /** Swaps the page as such a website does, without loading it again. */
    go: (to: string, key: string | null, notice = true) => { location.pathname = to; places = key ? [el(key)] : []; if (notice) seen(); return places; },
  };
}

test("a form appears when the website swaps to its page, and says which page that is", () => {
  const p = page("/");
  p.load();
  const [place] = p.go("/contact", "lead-form");
  const q = new URL(place!.firstChild!.src);
  assert.equal(q.origin + q.pathname, "https://app.test/f/lead-form");
  assert.equal(q.searchParams.get("page"), "https://agency.test/contact");
  assert.equal(q.searchParams.get("ref"), "https://www.google.com/");
});

test("a second copy of the script looks again, and a form is never put in twice", () => {
  const p = page("/");
  p.load();
  const [place] = p.go("/contact", "lead-form", false);
  assert.equal(place!.firstChild, null);
  p.load();
  const first = place!.firstChild;
  assert.ok(first);
  p.load();
  assert.equal(place!.firstChild, first);
});
