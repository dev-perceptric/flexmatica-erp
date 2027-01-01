import assert from "node:assert/strict";
import { test } from "node:test";
import fontkit from "@pdf-lib/fontkit";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, StandardFonts, decodePDFRawStream } from "pdf-lib";
import { extractText, getDocumentProxy } from "unpdf";
import { hasRtl, levelsOf, startsRtl, visual } from "../src/lib/bidi.ts";
import { flattenForm } from "../src/lib/contracts/flatten.ts";
import { unprintable } from "../src/lib/contracts/letters.ts";
import { type Mark, type Placed, type Sent } from "../src/lib/contracts/place.ts";
import { stampContract } from "../src/lib/contracts/stamp.ts";
import { facesFor, laidOut, pieces, textRuns } from "../src/lib/pdfFonts.ts";
import { openSheet } from "../src/lib/pdfSheet.ts";

const textOf = async (bytes: Uint8Array) => (await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true })).text;
const shown = (text: string) => {
  const chars = [...text];
  const levels = levelsOf(chars);
  return visual(chars.map((c, i) => ({ c, level: levels[i]! }))).map((x) => x.c).join("");
};

test("a line that mixes directions is drawn in the order a browser draws it", () => {
  // Checked against python-bidi, which follows Unicode's own tests. Shown before brackets are mirrored.
  assert.equal(shown("abc 123"), "abc 123");
  assert.equal(shown("\u05d0\u05d1\u05d2 abc 12"), "abc 12 \u05d2\u05d1\u05d0");
  assert.equal(shown("abc \u05d0\u05d1 (12) \u05d2"), "abc \u05d2 )12( \u05d1\u05d0");
  assert.equal(shown("\u05d0 $1,800.00 \u05d1"), "\u05d1 $1,800.00 \u05d0");
  assert.equal(shown("\u0627 5% \u0628"), "\u0628 %5 \u0627");
  assert.deepEqual([startsRtl("12 \u05d0 a"), startsRtl("12 a \u05d0"), hasRtl("caf\u00e9"), hasRtl("\u0645")], [true, false, false, true]);
});

/** Shapes and their places as HarfBuzz lays them out, the engine of the browsers. */
const SHAPED: [string, string, number[][]][] = [["arabic","الاتفاقية",[[261,0,101,65],[83,486,0,0],[292,0,39,-5],[18,373,0,0],[261,0,80,38],[53,447,0,0],[9,291,0,0],[256,0,171,-48],[52,495,0,0],[261,0,5,-59],[21,299,0,0],[10,363,0,0],[73,219,0,0],[8,238,0,0]]],
  ["arabic","مُحَمَّدٌ",[[349,0,36,-1],[29,532,0,0],[344,0,120,104],[341,0,128,-96],[78,578,0,0],[344,0,-6,-106],[26,637,0,0],[345,0,130,-100],[79,525,0,0]]],
  ["arabic","لله",[[83,486,0,0],[70,300,0,0],[72,260,0,0]]],
  ["arabic","شركة برايت",[[261,0,345,-165],[15,1093,0,0],[292,0,-28,-5],[21,299,0,0],[8,238,0,0],[31,371,-25,0],[290,0,31,-3],[19,269,0,0],[3,260,0,0],[261,0,101,65],[83,486,0,0],[61,412,0,0],[31,356,-40,0],[266,0,286,-131],[37,784,0,0]]],
  ["hebrew","הסוכנות",[[107,685,0,0],[124,301,0,0],[67,379,0,0],[52,515,0,0],[124,301,0,0],[89,643,0,0],[42,627,0,0]]],
  ["hebrew","שָׁלוֹם",[[23,684,0,0],[46,0,82,0],[124,291,-10,0],[55,522,0,0],[79,0,227,0],[100,0,539,0],[96,730,0,0]]],
  ["devanagari","क्षत्रिय",[[90,717,0,0],[539,259,0,0],[301,552,0,0],[81,580,0,0]]],
  ["devanagari","राष्ट्रीय",[[82,409,0,0],[31,259,0,0],[461,584,0,0],[502,0,-74,0],[33,259,0,0],[81,580,0,0]]],
  ["devanagari","श्रृंखला",[[314,708,0,0],[36,0,0,0],[100,0,0,0],[57,818,0,0],[83,678,0,0],[31,259,0,0]]],
  ["devanagari","अनुबंध नॉर्थविंड",[[5,764,0,0],[75,555,0,0],[34,0,0,0],[78,571,0,0],[100,0,0,0],[74,615,0,0],[3,260,0,0],[75,555,0,0],[45,259,0,0],[72,639,0,0],[500,0,0,0],[554,259,0,0],[84,556,0,0],[756,0,0,0],[68,535,0,0]]]];

test("Arabic, Hebrew and Hindi letters are joined as a browser joins them", async () => {
  const pdf = await PDFDocument.create();
  const faces = await facesFor(pdf, 400, SHAPED.map((s) => s[1]).join(" "));
  for (const [, word, want] of SHAPED) {
    const runs = textRuns([{ text: word, faces }]);
    assert.equal(runs.length, 1, word);
    const { glyphs, positions } = laidOut(runs[0]!);
    assert.deepEqual(glyphs.map((g, i) => [g.id, positions[i]!.xAdvance, positions[i]!.xOffset, positions[i]!.yOffset]), want, word);
  }
});

test("letters of every alphabet we carry are in the PDF, and none of them is empty", async () => {
  const words = ["\u5317\u98ce\u7259\u79d1\u9644\u4ef6", "\u682a\u5f0f\u4f1a\u793e\u30ce\u30fc\u30b9", "\ub178\uc2a4\uc708\ub4dc", "\u05d4\u05e1\u05db\u05dd", "\u0627\u062a\u0641\u0627\u0642\u064a\u0629", "\u0938\u0947\u0935\u093e", "\u2713\u2605", "\ud83c\udf89\ud83d\udcbb\ud83d\udc4d\u2764\ufe0f"];
  const sheet = await openSheet(words, { name: "Quote", title: "t", agency: "A", logo: null, currency: "USD" });
  for (const w of words) sheet.block(w, 10, 400);
  const bytes = await sheet.done();
  const text = await textOf(bytes);
  for (const w of words.slice(0, 4)) assert.ok(text.includes(w) || text.includes([...w].reverse().join("")), `${w} in ${text}`);
  assert.ok(!text.includes("\u25a1"), text);
  const pdf = await PDFDocument.load(bytes);
  let fonts = 0;
  for (const [, o] of pdf.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFDict) || !o.has(PDFName.of("FontFile2"))) continue;
    const font = fontkit.create(decodePDFRawStream(pdf.context.lookup(o.get(PDFName.of("FontFile2")), PDFRawStream) as PDFRawStream).decode()) as unknown as { numGlyphs: number; hmtx: unknown; getGlyph: (i: number) => { advanceWidth: number; path: { commands: unknown[] } } };
    // Inter is kept whole. The first shape of a small font is "missing", and a space is empty.
    if (font.numGlyphs > 60) continue;
    fonts++;
    for (let i = 1; i < font.numGlyphs; i++) assert.ok(font.getGlyph(i).path.commands.length, `shape ${i} of ${font.numGlyphs} is empty`);
  }
  assert.ok(fonts >= 8);
});

test("Chinese and Japanese lines end between letters, never before a closing mark", () => {
  assert.deepEqual(pieces("\u30b5\u30fc\u30d3\u30b9\uff08SEO\uff09\u3002"), ["\u30b5\u30fc", "\u30d3", "\u30b9", "\uff08SEO\uff09\u3002"]);
  assert.deepEqual(pieces("agreement"), ["agreement"]);
});

test("letters a PDF can't show are named before sending", () => {
  assert.equal(unprintable("Plain \u0141\u00f3d\u017a \u5317 \u05d0 \u0627 \u0938 \ud83c\udf89", null), null);
  assert.equal(unprintable("\u0e2a\u0e27\u0e31\u0e2a\u0e14\u0e35", "\u0ba4\u0bae\u0bbf\u0bb4\u0bcd"), "Thai and Tamil");
});

const PNG1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
/** A form as sloppy programs write them: a tick box without an "off" picture, a field its own list leaves out, one that was
 *  filled in without being drawn, and a hidden one. */
async function form({ cjk = false } = {}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Terms", { x: 20, y: 370, size: 12, font });
  const f = doc.getForm();
  const fee = f.createTextField("fee");
  fee.setText("FEE 4500");
  fee.addToPage(page, { x: 20, y: 300, width: 120, height: 20, font });
  const tick = f.createCheckBox("auto");
  tick.addToPage(page, { x: 20, y: 250, width: 15, height: 15 });
  (tick.acroField.getWidgets()[0]!.dict.lookup(PDFName.of("AP"), PDFDict).lookup(PDFName.of("N"), PDFDict)).delete(PDFName.of("Off"));
  const bare = f.createTextField("bare");
  bare.addToPage(page, { x: 20, y: 200, width: 160, height: 20, font });
  bare.acroField.dict.set(PDFName.of("V"), cjk ? PDFHexString.fromText("\u5317\u98ce") : PDFString.of("NET 30"));
  bare.acroField.getWidgets()[0]!.dict.delete(PDFName.of("AP"));
  const ghost = f.createTextField("ghost");
  ghost.setText("SECRET");
  ghost.addToPage(page, { x: 20, y: 150, width: 120, height: 20, font, hidden: true });
  bare.acroField.getWidgets()[0]!.dict.delete(PDFName.of("AP"));
  f.acroForm.dict.lookup(PDFName.of("Fields"), PDFArray).remove(0);
  return doc.save({ updateFieldAppearances: false });
}

test("what stands in a PDF's own fields is kept, however the form was written", async () => {
  const doc = await PDFDocument.load(await form());
  const { fields, bare } = await flattenForm(doc);
  assert.deepEqual([fields, bare.length], [4, 0]);
  assert.equal(doc.catalog.has(PDFName.of("AcroForm")), false);
  const text = await textOf(await doc.save());
  assert.match(text, /Terms/);
  assert.match(text, /FEE 4500/);
  assert.match(text, /NET 30/);
  assert.doesNotMatch(text, /SECRET/);
  // Words the plain font can't write are handed back, never dropped.
  const other = await flattenForm(await PDFDocument.load(await form({ cjk: true })));
  assert.deepEqual(other.bare.map((b) => b.text), ["\u5317\u98ce"]);
  assert.deepEqual(await flattenForm(await PDFDocument.create()), { fields: 0, bare: [] });
});

test("a signed copy always comes out: old files, and a signature picture nobody can read", async () => {
  const at = (x: Partial<Placed>): Placed => ({ id: "s", page: 1, x: 200, y: 300, w: 180, h: 40, kind: "signature", who: "client", required: true, label: "", ...x });
  const sent: Sent = { name: "K", fields: [at({}), at({ id: "n", y: 350, h: 20, kind: "name" })], values: {}, filled: {} };
  const me = (mark: string): Mark => ({ name: "Ana \u5317", mark, initials: null });
  const good = await textOf(await (await stampContract(await form({ cjk: true }), sent, me(PNG1), true)).save());
  assert.match(good, /FEE 4500/);
  assert.match(good, /\u5317\u98ce/);
  assert.match(good, /Ana \u5317/);
  assert.doesNotMatch(good, /unreadable/);
  const broken = await textOf(await (await stampContract(await form(), sent, me("data:image/png;base64,iVBORw0KGgoAAAA"), true)).save());
  assert.match(broken.replace(/\s+/g, " "), /Ana \u5317 \(signature image unreadable\)/);
});
