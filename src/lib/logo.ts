"use client";
import { contrast } from "./brand";

const [W, H, MOST] = [480, 160, 300_000];

/** A picture made small enough to travel with every quote: a PNG at most 480 by 160, without the empty space around it.
 *  A light logo gets the brand's color behind it, since quotes and emails are white. `wide` says it spells a name. */
export async function smallLogo(from: Blob | string, primary: string): Promise<{ png: string; wide: boolean }> {
  const url = typeof from === "string" ? from : URL.createObjectURL(from);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const [w, h] = [img.naturalWidth || W, img.naturalHeight || H];
    const fit = Math.min(1, 1600 / w, 1600 / h);
    const full = paint(Math.round(w * fit), Math.round(h * fit), (c, cw, ch) => c.drawImage(img, 0, 0, cw, ch));
    const { x, y, w: iw, h: ih, light } = ink(full);
    const wide = iw / ih > 2;
    const back = contrast(primary, "#ffffff") >= 3 ? primary : "#1b1b1b";
    for (const most of [1, 0.6, 0.35]) {
      const pad = light ? 14 * most : 0;
      const s = Math.min((W * most - pad * 2) / iw, (H * most - pad * 2) / ih, 1);
      const png = paint(Math.round(iw * s + pad * 2), Math.round(ih * s + pad * 2), (c, cw, ch) => {
        if (light) {
          c.fillStyle = back;
          c.beginPath();
          c.roundRect(0, 0, cw, ch, Math.min(16 * most, ch / 5));
          c.fill();
        }
        c.drawImage(full, x, y, iw, ih, pad, pad, cw - pad * 2, ch - pad * 2);
      }).toDataURL("image/png");
      if (png.length <= MOST) return { png, wide };
    }
    throw new Error("too big");
  } finally {
    if (typeof from !== "string") URL.revokeObjectURL(url);
  }
}

function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, w);
  canvas.height = Math.max(1, h);
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.imageSmoothingQuality = "high";
  draw(c, canvas.width, canvas.height);
  return canvas;
}

/** Where the drawing sits in its picture, and whether it's a light one made for a dark page. */
function ink(canvas: HTMLCanvasElement) {
  const { width: w, height: h } = canvas;
  const d = canvas.getContext("2d")!.getImageData(0, 0, w, h).data;
  let [x0, y0, x1, y1, seen, bright] = [w, h, -1, -1, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3]! < 24) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      seen++;
      if (Math.min(d[i]!, d[i + 1]!, d[i + 2]!) > 225) bright++;
    }
  if (!seen) throw new Error("empty picture");
  const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  // A picture with its own white background is fine on white; only a see-through one needs something behind it.
  return { ...box, light: seen < box.w * box.h * 0.97 && bright / seen > 0.85 };
}
