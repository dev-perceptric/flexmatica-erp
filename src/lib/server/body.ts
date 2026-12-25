import "server-only";

/** A request's text, or null once it's longer than allowed. The rest is never read. */
export async function bodyText(req: Request, most: number): Promise<string | null> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (req.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    if ((size += part.length) > most) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}
