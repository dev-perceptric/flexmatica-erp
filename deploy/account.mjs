// Prints a link where one person can choose a password. A new address gets an account first. For the first account, before
// the app can send emails: docker compose exec app node deploy/account.mjs you@example.com
const { AUTH_URL, APP_URL, SUPABASE_SECRET_KEY: key } = process.env;
const email = (process.argv[2] ?? "").trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Usage: node deploy/account.mjs <email>");
  process.exit(2);
}
const ask = async (path, body) => {
  const res = await fetch(`${AUTH_URL}/admin/${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
  return { ok: res.ok, data: await res.json().catch(() => ({})) };
};
const made = await ask("users", { email, email_confirm: true });
if (!made.ok && made.data.error_code !== "email_exists") throw new Error(made.data.msg ?? "The account couldn't be made");
const link = await ask("generate_link", { type: "recovery", email });
if (!link.ok) throw new Error(link.data.msg ?? "The link couldn't be made");
console.log(`${APP_URL}/password?token=${link.data.hashed_token}`);
