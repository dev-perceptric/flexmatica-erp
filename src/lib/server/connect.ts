import "server-only";
import { randomBytes } from "node:crypto";
import { clientOf, answerUrl, isOurs, readRequest, SCOPE } from "@/lib/connectRequest";
import { asUser, Refused, rpc } from "./db";

// Letting an assistant in (docs/logic.md, section 22): the standard sign-in for such connections, OAuth 2.1 with PKCE. The
// person says yes on our own page, the assistant trades a one-minute code for keys, and the database keeps only the keys'
// fingerprints (db/018_connections.sql).

/** Our own address. It names this server in every answer, so it comes from the settings and never from a request. */
export const issuer = () => (process.env.APP_URL?.trim() || "http://localhost:3000").replace(/\/$/, "");
const key = (kind: string) => `flex_${kind}_${randomBytes(32).toString("base64url")}`;

export const resourceInfo = () => ({ resource: `${issuer()}/mcp`, authorization_servers: [issuer()], scopes_supported: [SCOPE], bearer_methods_supported: ["header"], resource_name: "Flexmatica" });
export const signInInfo = () => ({
  issuer: issuer(),
  authorization_endpoint: `${issuer()}/connect`,
  token_endpoint: `${issuer()}/api/token`,
  authorization_response_iss_parameter_supported: true,
  client_id_metadata_document_supported: true,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: ["none"],
  code_challenge_methods_supported: ["S256"],
  scopes_supported: [SCOPE],
});
/** Sent with a refusal, so the assistant knows where to ask. */
export const challenge = () => `Bearer resource_metadata="${issuer()}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`;

/** The person pressed Allow: a code for the assistant, at its own address. */
export async function allow(token: string, ws: string, q: Record<string, string>): Promise<string> {
  const r = readRequest(issuer(), q);
  if (!r.ok) throw new Refused("Connection request not valid");
  const code = key("code");
  await asUser(token, "connect_allow", { p_ws: ws, p_client: r.client, p_client_id: r.asked.client_id, p_redirect: r.asked.redirect_uri, p_challenge: r.asked.code_challenge, p_code: code });
  return answerUrl(issuer(), r.asked.redirect_uri, r.asked.state, { code });
}

/** A code, or an older key, for new keys. */
export async function trade(form: URLSearchParams): Promise<{ status: number; body: object }> {
  const no = (error: string) => ({ status: 400, body: { error } });
  const f = (k: string) => form.get(k) ?? "";
  if (f("resource") && !isOurs(issuer(), f("resource"))) return no("invalid_target");
  const [access, refresh] = [key("access"), key("refresh")];
  let ok: boolean;
  if (f("grant_type") === "authorization_code") {
    if (!clientOf(f("client_id"), f("redirect_uri"))) return no("invalid_client");
    ok = await rpc<boolean>("connect_trade", { p_code: f("code"), p_verifier: f("code_verifier"), p_client_id: f("client_id"), p_redirect: f("redirect_uri"), p_access: access, p_refresh: refresh });
  } else if (f("grant_type") === "refresh_token") ok = await rpc<boolean>("connect_renew", { p_old: f("refresh_token"), p_client_id: f("client_id"), p_access: access, p_refresh: refresh });
  else return no("unsupported_grant_type");
  return ok ? { status: 200, body: { access_token: access, token_type: "Bearer", expires_in: 3600, refresh_token: refresh, scope: SCOPE } } : no("invalid_grant");
}

export type Reader = { ws: string; user: string; email: string; agency: string; timezone: string; currency: string; today: string };
export async function readerOf(req: Request): Promise<Reader | null> {
  const token = /^Bearer (flex_access_[A-Za-z0-9_-]{43})$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  return token ? rpc<Reader | null>("connect_who", { p_access: token }) : null;
}
