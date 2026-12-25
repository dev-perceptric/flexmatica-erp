import { readdir } from "node:fs/promises";
import { rpc } from "@/lib/server/db";

export const dynamic = "force-dynamic";

/** Which version runs here, whether its database is up to date, and when it was last backed up. The deploy waits for this, and it holds nothing private. */
export async function GET() {
  const [shipped, state] = await Promise.all([
    readdir("db").then((f) => f.filter((x) => x.endsWith(".sql")).sort().at(-1) ?? null, () => null),
    rpc<{ applied: string | null; backup: string | null; backup_away: string | null }>("server_state", {}).catch((e: unknown) => {
      console.error("Database", e instanceof Error ? e.message : e);
      return null;
    }),
  ]);
  return Response.json({ app: "flexmatica", commit: process.env.GIT_COMMIT || null, database: state !== null, migrations: { shipped, applied: state?.applied ?? null }, backup: state?.backup ?? null, backup_away: state?.backup_away ?? null }, { headers: { "Cache-Control": "no-store" } });
}
