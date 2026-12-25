import { NextResponse, type NextRequest } from "next/server";

// The sign-in service and the database API sit behind the app's own address, so neither is open to the internet and
// the browser only ever talks to one place. Where they live is read when a request comes in, not when the app is built.
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const [base, prefix] = pathname.startsWith("/auth/v1/") ? [process.env.AUTH_URL, "/auth/v1"] : [process.env.REST_URL, "/rest/v1"];
  // Managing every account needs the service key, which only the server holds. Nothing in a browser asks for it.
  if (!base || pathname.startsWith("/auth/v1/admin")) return new NextResponse(null, { status: 404 });
  return NextResponse.rewrite(new URL(base + pathname.slice(prefix.length) + search));
}
export const config = { matcher: ["/auth/v1/:path*", "/rest/v1/:path*"] };
