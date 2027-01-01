import "server-only";
import { Refused } from "./db";

/** Plenty for a form of a few fields, in bytes. */
export const SMALL = 64_000;

/** What a request sent, or null once it's longer than allowed. The rest is never read, whatever length it says it has. */
export async function bodyBytes(req: Request, most: number): Promise<Buffer<ArrayBuffer> | null> {
  if (Number(req.headers.get("content-length") ?? 0) > most) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (req.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    if ((size += part.length) > most) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}
export const bodyText = async (req: Request, most: number): Promise<string | null> => (await bodyBytes(req, most))?.toString("utf8") ?? null;
/** The fields somebody sent. Nothing at all when it isn't JSON, and a refusal in our own words when it's too long. */
export async function bodyJson(req: Request, most = SMALL, said = "This is too long to send"): Promise<Record<string, unknown>> {
  const text = await bodyText(req, most);
  if (text === null) throw new Refused(said);
  try {
    const d: unknown = JSON.parse(text);
    return d && typeof d === "object" ? (d as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
/** The one file of an upload, or null when there's none. */
export async function bodyFile(req: Request, most: number): Promise<File | null> {
  // A little more than the file: the form around it.
  const data = await bodyBytes(req, most + 100_000);
  if (data === null) throw new Refused("Files can be up to 10 MB");
  const f = (await new Response(data, { headers: { "Content-Type": req.headers.get("content-type") ?? "" } }).formData().catch(() => null))?.get("file");
  return f instanceof File ? f : null;
}
