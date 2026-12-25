import { inflateSync } from "node:zlib";

/** A web font (WOFF) unpacked into the plain font file inside it. A PDF can hold only the plain kind. */
export function unpackWoff(woff: Uint8Array): Uint8Array {
  const src = Buffer.from(woff.buffer, woff.byteOffset, woff.byteLength);
  if (src.toString("latin1", 0, 4) !== "wOFF") throw new Error("Not a WOFF font");
  const n = src.readUInt16BE(12);
  const tables = Array.from({ length: n }, (_, i) => {
    const at = 44 + i * 20;
    const [offset, packed, size] = [src.readUInt32BE(at + 4), src.readUInt32BE(at + 8), src.readUInt32BE(at + 12)];
    const raw = src.subarray(offset, offset + packed);
    return { tag: src.subarray(at, at + 4), sum: src.readUInt32BE(at + 16), data: packed < size ? inflateSync(raw) : raw };
  });
  const head = Buffer.alloc(12 + n * 16);
  const step = Math.floor(Math.log2(n));
  src.copy(head, 0, 4, 8);
  head.writeUInt16BE(n, 4);
  head.writeUInt16BE(16 << step, 6);
  head.writeUInt16BE(step, 8);
  head.writeUInt16BE(n * 16 - (16 << step), 10);
  const parts: Buffer[] = [head];
  let end = head.length;
  tables.forEach((t, i) => {
    const at = 12 + i * 16;
    t.tag.copy(head, at);
    head.writeUInt32BE(t.sum, at + 4);
    head.writeUInt32BE(end, at + 8);
    head.writeUInt32BE(t.data.length, at + 12);
    // Every table starts on a multiple of four.
    const padded = Buffer.concat([t.data, Buffer.alloc((4 - (t.data.length % 4)) % 4)]);
    parts.push(padded);
    end += padded.length;
  });
  return Buffer.concat(parts);
}
