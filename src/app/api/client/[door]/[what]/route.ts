import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { askFrom, fileFrom, sayFrom } from "@/lib/server/clients";
import { Refused } from "@/lib/server/db";

/** What a client or a guest sends from a project's page: a request, a comment, or a file for a request. */
export async function POST(req: Request, { params }: { params: Promise<{ door: string; what: string }> }) {
  const { door, what } = await params;
  // The first address is the visitor's, as the web server in front writes it.
  const who = { ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) || null, bearer: /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? null };
  return answer(async () => {
    if (what === "file") return fileFrom(door, req, who);
    const b = await bodyJson(req, 200_000);
    if (what === "request") return askFrom(door, b, who);
    if (what === "comment") return sayFrom(door, b, who);
    throw new Refused("Not found");
  }, what === "file" ? "Upload failed. Please try again." : "This couldn't be sent. Please try again.");
}
