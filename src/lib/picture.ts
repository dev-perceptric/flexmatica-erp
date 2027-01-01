"use client";
import type { SupabaseClient } from "@supabase/supabase-js";

const [SIDE, MOST] = [1600, 1_390_000];

/** Any picture the browser opens, as a JPEG small enough for a proposal, saved. Gives back its id. */
export const savePicture = async (sb: SupabaseClient, ws: string, file: File): Promise<string> => saveFile(sb, ws, "image", file.name, await smallJpeg(file));

/** Any picture the browser opens, as the base64 of a JPEG of at most 1 MB. */
export async function smallJpeg(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error("This picture could not be opened");
    });
    const [w, h] = [img.naturalWidth || SIDE, img.naturalHeight || SIDE];
    for (const side of [SIDE, 1100, 700]) {
      const s = Math.min(1, side / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * s));
      canvas.height = Math.max(1, Math.round(h * s));
      const c = canvas.getContext("2d")!;
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.imageSmoothingQuality = "high";
      c.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", 0.84).split(",")[1]!;
      if (data.length <= MOST) return data;
    }
    throw new Error("This picture is too large");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Saves a file, or finds the same one the agency already has: a contract uploaded for the tenth client takes no more room. */
export async function saveFile(sb: SupabaseClient, ws: string, kind: "image" | "pdf", name: string, data: string): Promise<string> {
  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(atob(data), (c) => c.charCodeAt(0))))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const same = await sb.from("files").select("id").eq("workspace_id", ws).eq("kind", kind).eq("sha", sha).order("created_at").limit(1);
  if (same.data?.[0]) return (same.data[0] as { id: string }).id;
  const { data: row, error } = await sb.from("files").insert({ workspace_id: ws, kind, name: name.trim().slice(0, 200) || "File", data }).select("id").single();
  if (error) throw new Error(error.message);
  return (row as { id: string }).id;
}
