import { answer } from "@/lib/server/answer";
import { bodyJson } from "@/lib/server/body";
import { book, slots } from "@/lib/server/meetings";

/** A booking link: the open times, or with {start, name, email, ...} a booking. */
export async function POST(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  return answer(async () => {
    const b = await bodyJson(req);
    if (b.start === undefined) return slots({ slug: name });
    // The first address is the visitor's, as the web server in front writes it.
    return book(name, b, req.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) || null);
  }, "Booking failed. Please try again.");
}
