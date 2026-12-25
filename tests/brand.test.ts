import assert from "node:assert/strict";
import { test } from "node:test";
import { brandVars, contrast, NO_BRAND, onColor, readable, readBrand } from "../src/lib/brand.ts";
import { firstFont, pickColors, pickFonts, readSite } from "../src/lib/brandSite.ts";
import { toHex } from "../src/lib/cssColor.ts";
import { isPublic } from "../src/lib/publicIp.ts";
import { PAGES } from "../dev/fake-sites.mjs";

const bright = readSite(PAGES["bright.test"]["/"], "https://bright.test/");
const css = `${bright.css}\n${PAGES["bright.test"]["/theme.css"]}`;

test("colors in every way CSS writes them", () => {
  for (const [raw, hex] of [["#0AF", "#00aaff"], ["#0f766eff", "#0f766e"], ["rgb(15, 118, 110)", "#0f766e"], ["rgb(15 118 110 / 90%)", "#0f766e"], ["hsl(0 100% 50%)", "#ff0000"], ["hsl(240, 100%, 50%)", "#0000ff"], ["0 100% 50%", "#ff0000"], ["oklch(62.8% 0.2577 29.23)", "#ff0000"]] as const) assert.equal(toHex(raw), hex, raw);
  for (const raw of ["rgba(0,0,0,.2)", "#0000001a", "red-ish", "transparent", "", "url(x)", "rgb(a,b,c)"]) assert.equal(toHex(raw), null, raw);
});

test("a WordPress site: its own colors, not the ones every WordPress site carries", () => {
  const c = pickColors(css, bright.themeColor);
  assert.deepEqual([c.primary, c.accent], ["#0f766e", "#f59e0b"]);
  assert.ok(!c.palette.includes("#cf2e2e") && !c.palette.includes("#0693e3"), c.palette.join());
  assert.deepEqual(pickFonts(css, bright.fonts), { heading: "Lora", body: "Manrope", radius: 24 });
});

test("the site's own logo, never a customer's", () => {
  assert.equal(bright.name, "Bright Search");
  assert.match(bright.svg ?? "", /^<svg class="logo"/);
  assert.ok(bright.logos.every((l) => !l.includes("acme")), bright.logos.join());
  assert.match(bright.about, /dental practices get found[^]*technical SEO, content and reviews/);
  assert.match(bright.about, /SEO for dental practices We grow/);
  assert.doesNotMatch(bright.about, /wp--preset|©/);
});

test("a site that says nothing gives nothing, not a crash", () => {
  for (const html of ["", "<html></html>", "plain words", "<svg><header>"]) {
    const s = readSite(html, "https://x.test/");
    assert.deepEqual([s.logos, s.svg, s.sheets], [[], null, []]);
  }
  assert.equal(pickColors("}{ a{color:}", null).primary, NO_BRAND.colors.primary);
  assert.deepEqual(pickFonts("body{font-family:Arial,sans-serif}"), { heading: null, body: null, radius: null });
});

test("font names", () => {
  for (const [list, name] of [['"__DM_Sans_a1b2c3", sans-serif', "DM Sans"], ["Inter Variable, Inter", "Inter"], ["-apple-system, 'Segoe UI', Poppins", "Poppins"], ["FontAwesome", null], ["Arial", null], ['"}</style><script>"', null]] as const) assert.equal(firstFont(list), name, list);
});

test("words stay readable on any color, and a saved brand can't carry anything else", () => {
  for (const c of ["#fffa56", "#0f766e", "#000000", "#ffffff", "#f59e0b", "#7c3aed"]) {
    assert.ok(contrast(onColor(c), c) >= 3, c);
    assert.ok(contrast(readable(c), "#ffffff") >= 4.5, c);
  }
  const bad = readBrand({ colors: { primary: "red;}body{display:none", accent: "#FFF" }, fonts: { heading: 'x";}', body: 4 }, radius: 99, palette: ["#123456", "nope"], wide: "yes" });
  assert.deepEqual(bad, { ...NO_BRAND, palette: ["#123456"] });
  for (const v of Object.values(brandVars(bad))) assert.doesNotMatch(v, /[;{}<]/);
  assert.deepEqual(readBrand(null), NO_BRAND);
});

test("only addresses on the open internet", () => {
  for (const ip of ["93.184.216.34", "2606:4700::1111"]) assert.ok(isPublic(ip), ip);
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.18.0.2", "192.168.1.1", "169.254.169.254", "100.100.1.1", "0.0.0.0", "255.255.255.255", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "localhost", ""]) assert.ok(!isPublic(ip), ip);
});
