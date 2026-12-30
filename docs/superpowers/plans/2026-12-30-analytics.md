# Step 7: Reports on work

**Goal:** a team sees how its work is going without counting tasks: what comes in and gets finished, who has how much, and the few numbers it wants to keep an eye on.

**Architecture:** `db/042_analytics.sql` gives one list of facts about tasks, with what the asker may see and nothing more. `src/lib/work.ts` turns facts into numbers and charts, on screen and on the server alike. So an analytics page, a dashboard and its shared link can't tell different stories.

## Decisions

- **Three new tabs under Reports:** Tasks, Workload and Dashboards. Projects stay as they are, apart from a **Reports** line in a project's menu that opens the Tasks report for it.
- **Tasks** covers a period, for every project or one, and for one cycle when a project is picked. It has created, finished, open, overdue and the usual time to finish. The chart shows created next to finished, or a ranking by person, project or status, or the time tasks spend in each column.
- **Finished** means a closed column that counts as done. Cancelled tasks are left out everywhere. Archived tasks still count, tasks in the trash don't.
- **Time in a column** is counted from a task's history, for tasks finished in the period. Columns with the same name count together.
- **Workload** shows open tasks for each person: overdue, this week, the next two weeks, later and without a date, in tasks or in estimated hours. A task for several people counts for each with an equal part of its hours.
- **A dashboard** is a list of widgets in a grid: Number, Over time, Ranking, Progress, Table, Task list and Text. It has its own projects (or all) and period. A viewer can look at another period without changing it.
- **Who sees a dashboard:** its maker, or the whole team. Each viewer sees the numbers of the projects they can open. The maker, owners and admins edit it.
- **A link** shows a team dashboard to anyone, with the numbers its maker sees. Only a dashboard the team can see can have one, so nothing leaves the agency without owners and admins being able to tell. The server works out the numbers and sends only those.
- **PDF** is the browser's own Save as PDF, with a print layout.

## Review focus

1. Numbers from a private project for a teammate who can't open it, or behind a link after its maker lost access.
2. The link sends only results: no emails, ids of people, or tasks that aren't shown.
3. A period's edges in the agency's time zone, and a cycle's days.
4. A dashboard of 30 widgets over 5,000 tasks opens fast.
5. A widget that names something deleted says so and leaves the rest standing.

## Tasks

- [x] **1. Database and the engine** with tests.
- [x] **2. Tasks and Workload.**
- [x] **3. Dashboards** with their editor.
- [x] **4. Link and print.**
- [x] **5. Walk, docs, rehearsal, review.**
