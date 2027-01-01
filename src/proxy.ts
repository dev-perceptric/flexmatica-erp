import { NextResponse, type NextRequest } from "next/server";
import { rpc } from "@/lib/server/db";

// The sign-in service and the database API sit behind the app's own address, so neither is open to the internet and
// the browser only ever talks to one place. Where they live is read when a request comes in, not when the app is built.
export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (req.method === "POST" && !(await roomFor(req, pathname))) return NextResponse.json({ code: 429, error_code: "over_request_rate_limit", msg: "Too many accounts from this network. Please try again in an hour" }, { status: 429 });
  const [base, prefix] = pathname.startsWith("/auth/v1/") ? [process.env.AUTH_URL, "/auth/v1"] : [process.env.REST_URL, "/rest/v1"];
  // Ours to answer (src/app/auth/v1/signup), however the address is spelled.
  if (/^\/auth\/v1\/+signup\/*$/.test(plain(pathname))) return pathname === "/auth/v1/signup" ? NextResponse.next() : new NextResponse(null, { status: 404 });
  // Managing every account needs the service key, which only the server holds. The app has no links to sign in with, and asking for
  // one would say who has an account.
  if (!base || /^\/auth\/v1\/+(admin|otp|magiclink)\b/.test(plain(pathname))) return new NextResponse(null, { status: 404 });
  if (tooBig(req, prefix === "/auth/v1")) return NextResponse.json({ message: "This is too large" }, { status: 413 });
  return NextResponse.rewrite(new URL(base + pathname.slice(prefix.length) + search));
}
const plain = (path: string) => { try { return decodeURIComponent(path); } catch { return path; } };
/** A 10 MB contract is 14 MB on its way to the database. Without a sign-in nobody sends that: files of clients go through the app. */
const MOST = { in: 16_000_000, out: 1_000_000, auth: 64_000 };
function tooBig(req: NextRequest, auth: boolean): boolean {
  // A browser always says how long a body is. One that doesn't say could be endless.
  if (req.headers.has("transfer-encoding")) return true;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY, bearer = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  return Number(req.headers.get("content-length") ?? 0) > (auth ? MOST.auth : bearer && bearer !== key ? MOST.in : MOST.out);
}
/** Each sign-up sends an email to an address that may be a stranger's. So one place on the internet gets only so many, and can't use up
 *  what everyone together may send. Without an address, or without an answer, the limit for all of them still counts. */
async function roomFor(req: NextRequest, pathname: string): Promise<boolean> {
  if (!/^\/auth\/v1\/+(signup|resend)\/*$/.test(plain(pathname))) return true;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64);
  return !ip || rpc<boolean>("signup_room", { p_ip: ip }).catch((e) => { console.error("Sign-up", e instanceof Error ? e.message : e); return true; });
}
export const config = { matcher: ["/auth/v1/:path*", "/rest/v1/:path*"] };
