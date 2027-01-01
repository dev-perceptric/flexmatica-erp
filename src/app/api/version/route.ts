import { readdir } from "node:fs/promises";
import { rpc } from "@/lib/server/db";

export const dynamic = "force-dynamic";

/** Which version runs here, whether its database is up to date, when it was last backed up, whether charging is held since a backup was put back, and how many invoices or charges couldn't be completed today. The deploy waits for this, and it holds nothing private. */
export async function GET() {
  const [shipped, state] = await Promise.all([
    readdir("db").then((f) => f.filter((x) => x.endsWith(".sql")).sort().at(-1) ?? null, () => null),
    rpc<{ applied: string | null; backup: string | null; backup_away: string | null; held: string | null; troubles: number }>("server_state", {}).catch((e: unknown) => {
      console.error("Database", e instanceof Error ? e.message : e);
      return null;
    }),
  ]);
  return Response.json({ app: "flexmatica", commit: process.env.GIT_COMMIT || null, database: state !== null, migrations: { shipped, applied: state?.applied ?? null }, backup: state?.backup ?? null, backup_away: state?.backup_away ?? null, held: state?.held ?? null, troubles: state?.troubles ?? 0 }, { headers: { "Cache-Control": "no-store" } });
}
