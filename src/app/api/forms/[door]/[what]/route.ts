import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { Refused } from "@/lib/server/db";
import { keepForm, seenForm, submitForm, uploadTo } from "@/lib/server/forms";

/** What a form's page sends: views of its pages, a client's answers so far, files, and the finished form. */
export async function POST(req: Request, { params }: { params: Promise<{ door: string; what: string }> }) {
  const { door, what } = await params;
  // The first address is the visitor's, as the web server in front writes it.
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) || null;
  return answer(async () => {
    if (what === "file") return uploadTo(door, req, ip);
    const b = await bodyJson(req, 1_000_000); // 60 long answers fit.
    if (what === "submit") return submitForm(door, b, ip);
    if (what === "keep") return keepForm(door, b);
    if (what === "seen") return seenForm(door, b.step);
    throw new Refused("Not found");
  }, what === "file" ? "Upload failed. Please try again." : "Submission failed. Please try again.");
}
