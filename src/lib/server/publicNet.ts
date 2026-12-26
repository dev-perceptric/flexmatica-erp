import "server-only";
import { lookup as resolve } from "node:dns";
import type { LookupFunction } from "node:net";
import { isPublic } from "@/lib/publicIp";

// For requests to an address someone typed: never this server's own network. The address is checked at the moment of
// connecting, so a name can't point somewhere else after the check.

/** Only on your own computer: pretend websites for the tests, "name=127.0.0.1:12114". Never set on a server. */
export const pretend = () => new Map((process.env.BRAND_TEST_SITES ?? "").split(",").filter(Boolean).map((x) => x.split("=") as [string, string]));

export const lookup: LookupFunction = (host, options, done) =>
  resolve(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error, "");
    if (!found.length || found.some((a) => !isPublic(a.address))) return done(Object.assign(new Error("Not a public address"), { code: "EPRIVATE" }), "");
    if (options.all) return done(null, found);
    done(null, found[0]!.address, found[0]!.family);
  });
