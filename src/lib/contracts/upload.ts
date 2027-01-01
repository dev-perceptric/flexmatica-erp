"use client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { notify } from "@/components/Undo";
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
  const { PDFDocument } = await import("pdf-lib");
  // The signed copy is written by another tool, which must be able to open it too. A locked file fails here, not at signing.
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }).catch(() => {
    throw new Error("This PDF is protected or damaged. Please export it again without a password.");
  });
  const { pages, sizes } = await readLayout(bytes);
  const fields = placeFound(detectFields(pages), ws.name, sizes, () => crypto.randomUUID().slice(0, 8));
  const name = file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 200) || "Contract";
  // The PDF's own form becomes part of its pages before it's saved, so the client signs on exactly what the signed copy shows.
  const { flattenForm } = await import("./flatten");
  const flat = await flattenForm(doc).catch(() => null);
  if (!flat || flat.bare.length) throw new Error("This PDF has form fields that can't be kept. Please print it to PDF and upload that.");
  const kept = flat.fields ? await doc.save() : bytes;
  if (kept.length > MOST) throw new Error("PDF files can be up to 10 MB");
  let data = "";
  for (let i = 0; i < kept.length; i += 0x6000) data += btoa(String.fromCharCode(...kept.subarray(i, i + 0x6000)));
  const file_id = await saveFile(sb, ws.id, "pdf", file.name, data);
  const full = (await sb.rpc("files_full", { p_ws: ws.id })).data as number | null;
  if (full && full >= 80) notify(`File storage is ${Math.min(full, 100)}% full. Deleting contract templates and drafts you no longer use makes room.`);
  return { file_id, pages: sizes, fields, name };
}
