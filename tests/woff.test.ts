import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import fontkit from "@pdf-lib/fontkit";
import { unpackWoff } from "../src/lib/woff.ts";

test("a web font unpacks into the same letters as a plain font", () => {
  const woff = readFileSync("node_modules/@fontsource/inter/files/inter-latin-400-normal.woff");
  const plain = Buffer.from(unpackWoff(woff));
  assert.equal(plain.readUInt32BE(0), 0x00010000, "a plain font file");
  const [a, b] = [fontkit.create(woff), fontkit.create(plain)];
  assert.deepEqual(b.characterSet, a.characterSet);
  assert.equal(b.layout("$1,948.50 every month").advanceWidth, a.layout("$1,948.50 every month").advanceWidth);
  assert.throws(() => unpackWoff(plain), /Not a WOFF/);
});
