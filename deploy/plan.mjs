// Gives an agency a plan without a payment, such as our own: docker compose exec app node deploy/plan.mjs you@example.com studio
// The address is the owner's. "none" takes it back.
const { REST_URL, SUPABASE_SECRET_KEY: key } = process.env;
const [email = "", plan = "", name] = process.argv.slice(2);
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["solo", "agency", "studio", "none"].includes(plan)) {
  console.error('Usage: node deploy/plan.mjs <owner\'s email> <solo|agency|studio|none> ["Agency name"]');
  process.exit(2);
}
const res = await fetch(`${REST_URL}/rpc/plan_gift`, { method: "POST", headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify({ p_email: email, p_plan: plan === "none" ? null : plan, p_name: name ?? null }) });
const said = await res.json().catch(() => null);
if (!res.ok) {
  console.error(said?.message ?? `Failed: ${res.status}`);
  process.exit(1);
}
console.log(plan === "none" ? `${said} has no free plan anymore` : `${said} has the ${plan} plan for free`);
