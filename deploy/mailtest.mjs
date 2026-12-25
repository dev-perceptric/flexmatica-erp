// Sends one email the way the app does, to see that emails are on: docker compose exec app node deploy/mailtest.mjs you@example.com
import { randomUUID } from "node:crypto";

const { CLARITIA_API_KEY: key, CLARITIA_API: api = "https://app.tryclaritia.com", APP_URL } = process.env;
const to = process.argv[2] ?? "";
const fail = (why) => {
  console.error(why);
  process.exit(1);
};
if (!key) fail("CLARITIA_API_KEY isn't set.");
const text = "This is a test. Flexmatica's emails are on.";
const body = JSON.stringify({ email: "flexmatica", from_name: "Flexmatica", to, subject: "Flexmatica emails are on", html: `<p style="font:15px/1.5 system-ui,sans-serif">${text}<br><a href="${APP_URL}">Open Flexmatica</a></p>`, text: `${text}\n${APP_URL}` });
const id = randomUUID();
let why = "";
for (let i = 0; i < 4; i++) {
  if (i) await new Promise((r) => setTimeout(r, 5000));
  try {
    const res = await fetch(`${api || "https://app.tryclaritia.com"}/api/v1/emails/send`, { method: "POST", signal: AbortSignal.timeout(20_000), headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": id }, body });
    const said = await res.json().catch(() => null);
    if (res.ok && said?.status === "suppressed") fail(`Claritia has ${to} on its blocked list, so nothing was sent.`);
    if (res.ok) {
      console.log(`Sent to ${to}`);
      process.exit(0);
    }
    why = `Claritia answered ${res.status}: ${said?.error?.message ?? "no reason given"}`;
    if (res.status < 500 && res.status !== 409 && res.status !== 429) break;
  } catch (e) {
    why = `Claritia couldn't be reached: ${e.cause?.message ?? e.message}`;
  }
}
fail(why);
