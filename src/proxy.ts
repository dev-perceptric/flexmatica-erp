import { NextResponse, type NextRequest } from "next/server";
import { rpc } from "@/lib/server/db";

// The sign-in service and the database API sit behind the app's own address, so neither is open to the internet and
// the browser only ever talks to one place. Where they live is read when a request comes in, not when the app is built.
export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (req.method === "POST" && !(await roomFor(req, pathname))) return NextResponse.json({ code: 429, error_code: "over_request_rate_limit", msg: "Too many accounts from this network. Please try again in an hour" }, { status: 429 });
  const [base, prefix] = pathname.startsWith("/auth/v1/") ? [process.env.AUTH_URL, "/auth/v1"] : [process.env.REST_URL, "/rest/v1"];
  // Managing every account needs the service key, which only the server holds. Nothing in a browser asks for it.
  if (!base || pathname.startsWith("/auth/v1/admin")) return new NextResponse(null, { status: 404 });
  return NextResponse.rewrite(new URL(base + pathname.slice(prefix.length) + search));
}
/** Each sign-up sends an email to an address that may be a stranger's. So one place on the internet gets only so many, and can't use up
 *  what everyone together may send. Without an address, or without an answer, the limit for all of them still counts. */
async function roomFor(req: NextRequest, pathname: string): Promise<boolean> {
  let plain = pathname;
  try { plain = decodeURIComponent(pathname); } catch { /* Then it's neither of these. */ }
  if (!/^\/auth\/v1\/+(signup|resend)\/*$/.test(plain)) return true;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64);
  return !ip || rpc<boolean>("signup_room", { p_ip: ip }).catch((e) => { console.error("Sign-up", e instanceof Error ? e.message : e); return true; });
}
export const config = { matcher: ["/auth/v1/:path*", "/rest/v1/:path*"] };
