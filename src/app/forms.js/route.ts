import { EMBED } from "@/lib/forms/embed";

export const GET = () => new Response(EMBED, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600", "Cross-Origin-Resource-Policy": "cross-origin", "Access-Control-Allow-Origin": "*" } });
