import "server-only";
import { rpc } from "./db";

const EVERY = 60_000;

/** Once a minute: due date reminders, and once a day old trash and pictures nothing shows anymore. It also runs where no emails are sent, because reminders reach the Inbox too. */
export function keepTasks(): void {
  const go = async () => {
    // Apart, so slow or failed tidying never holds up a reminder.
    for (const job of ["task_tick", "task_tidy"]) {
      try {
        await rpc(job, { p_now: new Date().toISOString() });
      } catch (e) {
        console.error("Tasks", job, e instanceof Error ? e.message : e);
      }
    }
    setTimeout(() => void go(), EVERY).unref();
  };
  void go();
}
