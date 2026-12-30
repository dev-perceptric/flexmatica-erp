import "server-only";
import { cache } from "react";
import { readBrand, type Look } from "@/lib/brand";
import { rpc } from "./db";

/** The brand behind a client's link. A page without it still works, in our own plain look. */
export const lookOf = cache(async (kind: "quote" | "agreement" | "bill" | "sale" | "invoice" | "book" | "meeting" | "form" | "request" | "client" | "dashboard" | "page" | "workspace", key: string): Promise<Look | null> => {
  const raw = /^[\w-]{1,100}$/.test(key) ? await rpc<unknown>("brand_of", { p_kind: kind, p_key: key }).catch(() => null) : null;
  if (!raw) return null;
  const { colors, fonts, radius, wide, style } = readBrand(raw);
  return { colors, fonts, radius, wide, style };
});
