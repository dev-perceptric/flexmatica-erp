"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { plainError, withRetry } from "@/lib/retry";
import { notify } from "../Undo";

export const FILE_MAX = 10_000_000;
export const toBase64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(new Error("Couldn't read the file")); r.readAsDataURL(f); });

/** Always saved, never opened here: a file from someone else can be a web page. */
export async function download(sb: SupabaseClient, table: string, f: { id: string; name: string }) {
  const { data, error } = await withRetry(() => sb.from(table).select("data").eq("id", f.id).single());
  if (error || !data) return notify(plainError(error?.message ?? "", "Couldn't download the file"));
  const bytes = Uint8Array.from(atob((data as { data: string }).data), (c) => c.charCodeAt(0));
  giveFile(bytes, f.name);
}

/** The bytes a file was kept as, given to whoever asked for it. */
export function giveFile(data: BlobPart, name: string, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
