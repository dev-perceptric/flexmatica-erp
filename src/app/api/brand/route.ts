import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { findBrand } from "@/lib/server/brand";
import { asUser, Refused } from "@/lib/server/db";

/** Reads an agency's brand from its website: {ws, site}. Nothing is saved until the person agrees. */
export async function POST(req: Request) {
  return answer(async () => {
    const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
    const { ws, site } = (await bodyJson(req)) as { ws?: unknown; site?: unknown };
    if (!token || typeof ws !== "string" || !/^[0-9a-f-]{36}$/.test(ws) || typeof site !== "string" || site.length > 300) throw new Refused("Unknown request");
    // Only the agency's admins, and not without end.
    await asUser(token, "brand_look", { p_ws: ws });
    return findBrand(site);
  }, "The website could not be read. Please add the brand by hand.");
}
