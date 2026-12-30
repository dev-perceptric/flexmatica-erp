// Where each list lives, so a saved view opens from the sidebar, from search or from a link.

const PATHS: Record<string, string> = {
  project: "/projects", goal: "/projects/goals", release: "/projects/releases", my_task: "/tasks", all_task: "/tasks/all", company: "/clients", person: "/people", deal: "/deals", quote: "/quotes", payment: "/payments", invoice: "/invoices", scheduled: "/invoices/scheduled",
  proposal: "/proposals", contract: "/contracts", proposal_template: "/proposals/templates", contract_template: "/contracts/templates", form: "/forms", form_submission: "/forms/submissions", form_template: "/forms/templates",
  report_revenue: "/reports", report_quotes: "/reports/quotes", report_forecast: "/reports/forecast", report_unpaid: "/reports/unpaid", report_clients: "/reports/clients", report_time: "/reports/time", report_tasks: "/reports/tasks", report_workload: "/reports/workload",
  increase: "/clients/increases", move: "/clients/moves", book: "/settings/accounting/entries", delivery: "/settings/integrations/deliveries",
};
/** The address that opens a view, or its list when `id` is null. */
/** `within` is the project or the team it belongs to. */
export function viewPath(object: string, within: string | null, id: string | null): string {
  const path = object === "team_task" && within ? `/projects/teams/${within}/work` : (object === "task" || object === "time") && within ? `/projects/${within}${object === "time" ? "/time" : ""}` : (PATHS[object] ?? "/");
  return id ? `${path}?view=${id}` : path;
}
