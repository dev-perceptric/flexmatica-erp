// Text files as Excel and others save them: UTF-8, UTF-16 ("Unicode Text") or the older Western encoding. Pure, so it's tested.

/** A file's text, without the mark some programs put first. */
export function decodeText(bytes: Uint8Array): string {
  const as = (name: string, fatal = false) => new TextDecoder(name, { fatal }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return as("utf-16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return as("utf-16be");
  // UTF-16 without its mark: every other byte of ordinary text is zero.
  const head = bytes.subarray(0, 200);
  const zeros = [0, 0];
  head.forEach((b, i) => b === 0 && zeros[i % 2]!++);
  if (head.length >= 4 && zeros[1]! > head.length / 4) return as("utf-16le");
  if (head.length >= 4 && zeros[0]! > head.length / 4) return as("utf-16be");
  try {
    return as("utf-8", true);
  } catch {
    return as("windows-1252");
  }
}
