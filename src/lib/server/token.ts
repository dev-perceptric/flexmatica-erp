import "server-only";

/** Who a token belongs to, once the database has accepted it: its middle part holds the id. */
export const personOf = (token: string) => (JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as { sub: string }).sub;
