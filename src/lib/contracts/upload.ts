"use client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { saveFile } from "../picture";
import { detectFields } from "./fields";
import { readLayout } from "./layout";
import { placeFound, type PageSize, type Placed } from "./place";

const MOST = 10 * 1024 * 1024;

/** A contract PDF checked, read for the places to sign, and saved. Everything happens in the browser. */
export async function uploadContract(sb: SupabaseClient, ws: { id: string; name: string }, file: File): Promise<{ file_id: string; pages: PageSize[]; fields: Placed[]; name: string }> {
  if (file.size > MOST) throw new Error("PDF files can be up to 10 MB");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") throw new Error("PDF file required");
  // The signed copy is written by another tool, which must be able to open it too. A locked file fails here, not at signing.
  const { PDFDocument } = await import("pdf-lib");
  await PDFDocument.load(bytes, { updateMetadata: false }).catch(() => {
    throw new Error("This PDF is protected or damaged. Please export it again without a password.");
  });
  const { pages, sizes } = await readLayout(bytes);
  const fields = placeFound(detectFields(pages), ws.name, sizes, () => crypto.randomUUID().slice(0, 8));
  const name = file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 200) || "Contract";
  let data = "";
  for (let i = 0; i < bytes.length; i += 0x6000) data += btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000)));
  return { file_id: await saveFile(sb, ws.id, "pdf", file.name, data), pages: sizes, fields, name };
}
