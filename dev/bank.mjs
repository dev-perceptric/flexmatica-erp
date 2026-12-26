// Says how the newest bank payment on the stand-in for Stripe ends: node --env-file=.env.local dev/bank.mjs paid
// Or: failed insufficient_funds, failed account_closed, returned debit_not_authorized.
const [end = "paid", code = null] = process.argv.slice(2);
const ask = async (body) => (await fetch(`${process.env.STRIPE_API}/_test`, { method: "POST", body: JSON.stringify(body) })).json();
const pi = (await ask({})).intents.filter((x) => x.status === (end === "returned" ? "succeeded" : "processing")).at(-1);
if (!pi) throw new Error("No bank payment to end");
await ask({ bank: pi.id, end, code });
console.log(`${pi.id}: ${end}${code ? `, ${code}` : ""}`);
