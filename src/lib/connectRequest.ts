// What an assistant asks for when it wants to read an agency's data (docs/logic.md, section 22). No imports, so tests load
// it directly. Only assistants listed here can ask, and each only ever gets its answer at its own address.

type Client = { client: "chatgpt" | "claude"; name: string };
const ID = /^https:\/\/chatgpt\.com\/oauth\/(?:([A-Za-z0-9_-]{1,100})\/)?client\.json$/;
const SHARED = "https://chatgpt.com/connector_platform_oauth_redirect";
// One address each, from Claude's own page about itself: https://claude.ai/oauth/mcp-oauth-client-metadata
const CLAUDE = { id: "https://claude.ai/oauth/mcp-oauth-client-metadata", back: "https://claude.ai/api/mcp/auth_callback" };

/** The assistant a request comes from, if it's one we know and the answer goes back to it. */
export function clientOf(id: string, redirect: string): Client | null {
  if (id === CLAUDE.id) return redirect === CLAUDE.back ? { client: "claude", name: "Claude" } : null;
  const found = ID.exec(id);
  if (!found) return null;
  const own = found[1] ? `https://chatgpt.com/connector/oauth/${found[1]}` : SHARED;
  return redirect === own || redirect === SHARED ? { client: "chatgpt", name: "ChatGPT" } : null;
}

export const SCOPE = "agency:read";
export type Asked = { client_id: string; redirect_uri: string; code_challenge: string; state: string };
export type Read = { ok: true; asked: Asked; name: string; client: Client["client"]; no: string } | { ok: false; back: string | null };

/** The address the assistant is waiting at, with our answer. `iss` proves the answer is ours. */
export function answerUrl(issuer: string, redirect: string, state: string, more: Record<string, string>): string {
  const url = new URL(redirect);
  for (const [k, v] of Object.entries({ ...more, ...(state ? { state } : {}), iss: issuer })) url.searchParams.set(k, v);
  return url.toString();
}

/** Reads a request from the address bar. A bad one goes back to the assistant with the reason, or nowhere if it isn't one of ours. */
export function readRequest(issuer: string, q: Record<string, string | string[] | undefined>): Read {
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : "");
  const asked = { client_id: one("client_id"), redirect_uri: one("redirect_uri"), code_challenge: one("code_challenge"), state: one("state") };
  const who = clientOf(asked.client_id, asked.redirect_uri);
  if (!who || asked.state.length > 4000) return { ok: false, back: null };
  const no = (error: string) => answerUrl(issuer, asked.redirect_uri, asked.state, { error });
  if (one("response_type") !== "code") return { ok: false, back: no("unsupported_response_type") };
  if (one("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(asked.code_challenge)) return { ok: false, back: no("invalid_request") };
  if (one("resource") && !isOurs(issuer, one("resource"))) return { ok: false, back: no("invalid_target") };
  return { ok: true, asked, ...who, no: no("access_denied") };
}
/** Whether a key is being asked for this server and no other. */
export const isOurs = (issuer: string, resource: string) => resource.replace(/\/$/, "") === `${issuer}/mcp`;
