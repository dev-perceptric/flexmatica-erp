/** Starts the monthly billing job, the emails, the accounting sync, the events for other apps and the task reminders with the server. Each run only does what's due, so more servers or a restart are fine. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Left out and left empty both mean 15. Only a written 0 turns it off.
  const minutes = Number(process.env.BILLING_MINUTES || 15);
  const [{ stripe }, { keepBilling }] = await Promise.all([import("./lib/server/stripe"), import("./lib/server/billing")]);
  const s = stripe();
  if (process.env.SUPABASE_SECRET_KEY) {
    const [{ keepMail }, { keepTelling }] = await Promise.all([import("./lib/server/mail"), import("./lib/server/told")]);
    keepMail();
    keepTelling();
    (await import("./lib/server/events")).keepEvents();
    (await import("./lib/server/tasks")).keepTasks();
    (await import("./lib/server/scripts")).keepScripts();
  }
  if (minutes > 0 && process.env.SUPABASE_SECRET_KEY && process.env.COMPOSIO_API_KEY) (await import("./lib/server/books")).keepBooks(s, minutes);
  if (s && minutes > 0 && process.env.SUPABASE_SECRET_KEY) {
    keepBilling(s, minutes);
    (await import("./lib/server/plan")).keepPlans(s, minutes);
  }
}
