import { eventIcs } from "@/lib/ics";
import { calendarEvent, type OpenMeeting } from "@/lib/meetings";
import { rpc } from "@/lib/server/db";
import { appUrl } from "@/lib/server/stripe";

/** The meeting as a calendar file. A real address, because phones only open their calendar from one. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const m = /^[0-9a-f]{64}$/.test(token) ? await rpc<OpenMeeting | null>("meeting_open", { p_token: token }) : null;
  if (!m) return new Response("Meeting not found", { status: 404 });
  return new Response(eventIcs(calendarEvent(m, token, `${appUrl(req)}/book/m/${token}`)), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="meeting.ics"', "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
