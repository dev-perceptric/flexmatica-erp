import "server-only";
import { rpc } from "./db";

const EVERY = 60_000;

/** Once a minute: due date reminders, and once a day old trash and pictures nothing shows anymore. It also runs where no emails are sent, because reminders reach the Inbox too. */
export function keepTasks(): void {
  const go = async () => {
    try {
      await rpc("task_tick", { p_now: new Date().toISOString() });
    } catch (e) {
      console.error("Tasks", e instanceof Error ? e.message : e);
    }
    setTimeout(() => void go(), EVERY).unref();
  };
  void go();
}
