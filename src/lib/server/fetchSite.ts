import "server-only";
import { lookup as resolve } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { isPublic } from "@/lib/publicIp";

// Reading a website someone typed. Only public http(s) addresses on their usual ports, never this server's own network:
// the address is checked at the moment of connecting, so a name can't point somewhere else after the check.

/** Only on your own computer: a pretend website for the tests, "name=127.0.0.1:12114". Never set on a server. */
const pretend = () => new Map((process.env.BRAND_TEST_SITES ?? "").split(",").filter(Boolean).map((x) => x.split("=") as [string, string]));

const lookup: LookupFunction = (host, options, done) =>
  resolve(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error, "");
    if (!found.length || found.some((a) => !isPublic(a.address))) return done(Object.assign(new Error("Not a public address"), { code: "EPRIVATE" }), "");
    if (options.all) return done(null, found);
    done(null, found[0]!.address, found[0]!.family);
  });

export type Got = { url: string; type: string; bytes: Buffer; text: () => string };
const REDIRECTS = 5;

function once(url: URL, accept: string, max: number, ms: number): Promise<{ status: number; headers: http.IncomingHttpHeaders; bytes: Buffer }> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const local = pretend().get(host);
  if (!local) {
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password) throw new Error("Unsupported address");
    if (isIP(host) ? !isPublic(host) : !host.includes(".")) throw new Error("Not a public address");
  }
  const at = local ? new URL(`http://${local}${url.pathname}${url.search}`) : url;
  return new Promise((ok, no) => {
    const req = (at.protocol === "https:" ? https : http).get(
      at,
      { ...(local ? {} : { lookup }), agent: false, signal: AbortSignal.timeout(ms), headers: { ...(local ? { host } : {}), "user-agent": "Mozilla/5.0 (compatible; Flexmatica brand reader)", accept, "accept-language": "en", "accept-encoding": "gzip, br, deflate" } },
      (res) => {
        const status = res.statusCode ?? 0;
        const parts: Buffer[] = [];
        let size = 0;
        res.on("data", (b: Buffer) => {
          size += b.length;
          if (size > max) req.destroy(new Error("Too big"));
          else parts.push(b);
        });
        res.on("error", no);
        res.on("end", () => {
          try {
            const raw = Buffer.concat(parts);
            const how = res.headers["content-encoding"];
            // The limit holds for what comes out too, so a small file can't unpack into a huge one.
            const limit = { maxOutputLength: max };
            ok({ status, headers: res.headers, bytes: how === "gzip" ? gunzipSync(raw, limit) : how === "br" ? brotliDecompressSync(raw, limit) : how === "deflate" ? inflateSync(raw, limit) : raw });
          } catch (e) {
            no(e);
          }
        });
      },
    );
    req.on("error", no);
  });
}

/** A public address's content. Throws when it can't be reached, answers with an error, or is over `max` bytes. */
export async function getSite(address: string, { accept = "text/html,*/*;q=0.5", max = 3 << 20, ms = 10_000 } = {}): Promise<Got> {
  let url = new URL(address);
  for (let hop = 0; hop <= REDIRECTS; hop++) {
    const res = await once(url, accept, max, ms);
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      url = new URL(res.headers.location, url);
      continue;
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`Answered ${res.status}`);
    const type = res.headers["content-type"] ?? "";
    const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? "utf-8";
    return {
      url: url.href,
      type: type.split(";")[0]!.trim().toLowerCase(),
      bytes: res.bytes,
      text: () => {
        try {
          return new TextDecoder(charset).decode(res.bytes);
        } catch {
          return new TextDecoder().decode(res.bytes);
        }
      },
    };
  }
  throw new Error("Too many redirects");
}
