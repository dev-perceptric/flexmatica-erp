import { signInInfo } from "@/lib/server/connect";

export const dynamic = "force-dynamic";
/** How an assistant signs in. */
export const GET = () => Response.json(signInInfo());
