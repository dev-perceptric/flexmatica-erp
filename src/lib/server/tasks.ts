import "server-only";
import { rpc } from "./db";

const EVERY = 60_000;

/** Once a minute: cycles that start or end, repeating tasks, due date reminders, automations that wait for a date, old tasks, and once a day old trash and pictures nothing shows anymore. It also runs where no emails are sent, because reminders reach the Inbox too. */
export function keepTasks(): void {
  const go = async () => {
    // Apart, so one that is slow or fails never holds up a reminder.
    for (const job of ["plan_tick", "task_tick", "rules_tick", "task_tidy", "ai_tidy", "control_tidy"]) {
      try {
        await rpc(job, { p_now: new Date().toISOString() });
        // What a change to hundreds of tasks left for later, a few seconds at a time.
        if (job === "rules_tick") for (let i = 0; i < 40 && (await rpc<boolean>("rules_rest", {})); i++);
      } catch (e) {
        console.error("Tasks", job, e instanceof Error ? e.message : e);
      }
    }
    setTimeout(() => void go(), EVERY).unref();
  };
  void go();
}
