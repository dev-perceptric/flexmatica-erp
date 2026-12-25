import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/** Whether a request to run a job carries the job secret. */
export function isJob(req: Request): boolean {
  const secret = process.env.JOB_SECRET?.trim();
  return Boolean(secret) && same(req.headers.get("authorization") ?? "", `Bearer ${secret}`);
}
