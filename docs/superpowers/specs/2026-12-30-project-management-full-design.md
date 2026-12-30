# Full project management: feature map and design

Status: approved 2026-12-30. Step 1 is live (`../plans/2026-12-30-better-tasks.md`). Step 2 is live (`../plans/2026-12-30-task-views.md`). Step 3 (`../plans/2026-12-30-planning.md`), step 4 (`../plans/2026-12-30-time.md`), step 5 (`../plans/2026-12-30-clients.md`), step 6 (`../plans/2026-12-30-rules.md`) and step 7 (`../plans/2026-12-30-analytics.md`) are built and wait for a go-ahead. It extends `2026-12-30-projects-design.md`, whose step 1 is live, and replaces that file's build order and its "Not in this version" list.

## Why

The owner wants everything Plane does for project management inside Flexmatica, so an agency can run all its work here and never needs a second tool.

**Goals**

- Every project management feature in Plane has a counterpart here, including the ones Plane only sells on its paid plans.
- It stays connected to clients, quotes and billing, which Plane doesn't have.
- A small agency can ignore whatever it doesn't need.

**Would make it a failure:** a crowded screen for a team of three, slower quoting and billing, or a client seeing something private.

**Clean-room rule, unchanged:** Plane is AGPL. Only its public guides are read. Its source stays closed to us, and its code, text, icons and styling aren't used.

## How this was researched

From docs.plane.so on 2026-12-30: the core pages on projects, work items, planning, views, intake, automations, pages and roles were read in full. The pages on the query language, AI, Slack, GitHub, databases, scripts and audit logs were skimmed for their scope only. Each step below rereads its own pages before it's built. Sign-in, seats, billing and hosting pages were left out, because Flexmatica has its own.

Plans in the tables are Plane's own: Free, Pro, Business, Enterprise (Enterprise Grid). Where a feature is split across plans, the lowest one is given. Plane changes its plans often, so check before using them in marketing.

## Feature map

**Have** is live today, **Partly** covers some of it, **Missing** is not there. The last column is the step that finishes it.

### Projects

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Projects, key, lead, members, dates, open or private, archive | Free | Have | |
| Link to a client, several per client | | Have (Plane has none) | |
| Turn parts on and off per project | Free | Missing | 3 |
| Overview page: progress, details, links, files, activity | Pro | Partly (progress) | 3 |
| Updates: on track, at risk, off track, with a snapshot of progress | Pro | Missing | 3 |
| Projects as a board, list, gallery and timeline | Free, Pro | Partly (list) | 9 |
| Own project stages, priority and labels | Pro | Partly (four fixed stages) | 9 |
| Project templates and copies | Business | Missing | 3 |
| Follow a whole project, default assignee | Free, Business | Missing | 1 |

### Tasks

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Title, status, priority, assignees, dates, files, history, number | Free | Have | |
| Formatted description with a `/` menu, pictures, tables, mentions | Free | Partly (plain text) | 1 |
| Description history and restore | Free | Missing | 1 |
| Subtasks at any depth, across projects, with progress | Free | Partly (one level) | 1 |
| Links, relations (related, duplicate) | Free | Missing | 1 |
| Blocked by and blocking | Free | Missing | 1 |
| Start-to-start and finish-to-finish links | Pro | Missing | 2 |
| Managed labels with color, order and groups | Free | Partly (free text) | 1 |
| Estimates in points, sizes or hours | Free, Pro | Partly (hours) | 3 |
| Private drafts, "create another" | Free | Missing | 1 |
| Copy a task, also to another project | Pro | Missing | 1 |
| Move to another project | Free, Business | Have | |
| Archive, and trash with restore for 60 days | Free | Partly (10 seconds to undo) | 1 |
| Open beside the list, in a window or full page | Free | Partly (beside only) | 1 |
| Votes and emoji reactions | Free | Missing | 1 |
| Time spent in each status | Pro | Missing | 7 |
| Edit many at once | Pro | Partly | 1 |
| Task templates | Pro | Missing | 3 |
| Task types with their own fields (text, number, choice, yes/no, date, person, link, rating, slider, formula), required or optional | Pro, Business | Missing | 6 |
| Levels between types, such as Epic above Task | Pro, Enterprise | Missing | 6 |
| Open a prefilled new task from a link | Free | Missing | 1 |

### Conversation and notifications

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Comments with mentions and editing | Free | Have | |
| Formatted comments, replies, reactions, link to a comment | Free | Missing | 1 |
| Follow a task, and follow automatically when you take part | Free | Missing | 1 |
| Inbox in the app: all, mentions, read, snooze, archive | Free | Missing | 1 |
| Emails with a switch per kind | Free | Partly (two kinds) | 1 |
| Due date reminders | Business | Missing | 1 |
| Hide a comment as an admin | Enterprise | Missing | 10 |

### Views

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Board, table, calendar, filters, sorting, saved views | Free | Have | |
| Separate grouped list | Free | Partly (grouped table) | 2 |
| Timeline with bars to drag and links between tasks | Free, Pro | Missing | 2 |
| Rows as well as columns on a board | Free | Missing | 2 |
| Choose which fields a card shows, drag into any order | Free | Partly | 2 |
| Views across all projects | Free | Partly (My tasks) | 2 |
| Private, locked, shared and favorite views | Free to Business | Missing | 2 |
| Typed search language | Pro | Missing | 10 |
| ⌘K, single-key shortcuts, favorites, recent items | Free | Missing | 2 |
| Search in every task, comment and page | Free | Partly | 2 |
| Sticky notes | Free | Missing | 2 |

### Planning

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Cycles with dates, progress and a burn-down chart | Free | Missing | 3 |
| Cycles that make themselves and roll unfinished work over | Business | Missing | 3 |
| Running cycles of all projects on one page | Pro | Missing | 3 |
| Modules: a part of a project with a lead, dates and status | Free | Missing | 3 |
| Milestones | Pro | Missing | 3 |
| Repeating tasks | Business | Missing | 3 |

### Time

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Timer and hours typed in by hand | Pro | Missing | 4 |
| Time report per person, project and period, with export | Pro | Missing | 4 |
| Planned next to logged, billable hours | | Missing (Plane has less) | 4 |

### Clients and requests

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Request queue: accept, decline, snooze, mark as duplicate | Free | Missing | 5 |
| Requests by form | Business | Partly (forms make clients) | 5 |
| Requests by email | Business | Missing | 5 |
| Public page of a project | Free | Missing | 5 |
| Client records and their requests | Business | Have records | 5 |
| Tasks from a signed quote | | Missing (Plane has none) | 5 |

### Rules and automation

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Archive or close old tasks by themselves | Free | Missing | 6 |
| "When this happens, if that is true, do this" | Business | Missing | 6 |
| Which status may follow which, and who may move it | Business | Missing | 6 |
| Approval before a task moves on | Enterprise | Missing | 6 |
| Send a webhook from an automation | Enterprise | Partly (webhooks) | 6 |

### Reports

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Analytics: created and finished, per project, person, cycle | Free, Pro | Missing | 7 |
| Workload per person | Free, Pro | Missing | 7 |
| Dashboards built from charts, numbers and tables | Pro, Business | Missing | 7 |
| Share a dashboard by link, export to PDF | Business | Missing | 7 |

### Pages

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Pages in a project, with the same editor | Free | Missing | 8 |
| Wiki for the whole agency, in collections | Pro | Missing | 8 |
| Pages inside pages, templates, version history | Free to Business | Missing | 8 |
| Private, shared and public pages, export | Free to Business | Missing | 8 |
| Comments next to the text | Business | Missing | 8 |
| Two people typing in one page at once | Free | Missing | 8 |
| Tables with typed columns inside a page | Enterprise | Missing | 10 |

### Above projects

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Goals that group projects and tasks (Plane: initiatives) | Pro | Missing | 9 |
| Teams with their own work, views and pages | Pro | Missing | 9 |
| Releases: what goes out together, with notes | Business | Missing | 9 |

### People, moving in, other apps

| Feature | Plane plan | Here | Step |
|---|---|---|---|
| Commenter and guest roles in a project | Free | Missing | 5 |
| Custom roles, tasks hidden from some people | Enterprise | Missing | 10 |
| Import and export as a spreadsheet | Free | Have | |
| Move in from ClickUp, Asana, Jira, Linear, Notion | Pro | Missing | 10 |
| Slack: a message when something happens | Pro | Partly (quotes, payments) | 6 |
| GitHub | Pro | Missing | 10 |
| AI that answers about tasks and changes them | Pro | Partly (clients and money) | 10 |
| Own scripts, change log for auditors, central rules | Enterprise | Missing | 10 |

## Approaches

| Approach | Trade-off |
|---|---|
| **In steps, daily work first (recommended)** | Each step goes live by itself and is useful alone. Reports and wiki come later |
| In steps, what earns agencies money first (time, quotes, client page) | Sets us apart from Plane sooner, on tasks that are still thinner than ClickUp's |
| Everything on one branch, live at the end | One big launch, but months of changes are tested by nobody until then, and one bug holds back all of it |

## Build order

Each step gets its own short design and plan, and goes live only after the owner says so.

1. **Better tasks:** formatted text, subtasks at any depth, links and blocking, managed labels, replies and reactions, following, Inbox, reminders, drafts, copies, archive and trash.
2. **Views:** timeline, grouped list, board rows, card fields, views across projects, private and shared views, favorites, shortcuts, search, notes.
3. **Planning:** cycles, modules, milestones, repeating tasks, templates, estimates, project overview and updates, parts on and off.
4. **Time:** timer, entries, time report, planned next to logged.
5. **Clients:** client page, requests by page, form and email, guest roles, tasks from quotes.
6. **Types and rules:** task types and fields, allowed moves, approvals, automations, Slack for tasks.
7. **Reports:** analytics, workload, dashboards.
8. **Pages and wiki.**
9. **Above projects:** goals, teams, releases, project stages.
10. **Last:** move in from ClickUp and Asana first, then the AI assistant, GitHub, custom roles and the rest of the Enterprise list. The owner decides piece by piece, because few small agencies need the Enterprise ones.

## Rules that hold for every step

- **A new project looks as simple as today.** Cycles, modules, milestones, time, types, rules and pages start off. A project turns on what it needs, and a template can turn them on for it.
- **Nothing that's live breaks.** Labels typed today become managed labels with the same names. Descriptions stay as they are and become formatted text. Task numbers and links keep working.
- **One editor.** Descriptions, comments and pages use the same formatted text. It's cleaned on the server, because clients and forms can send text too.
- **Database rules decide who sees what**, for every new table, with a check in `tests/live/access.test.mjs`. A link between tasks shows only "Private task" to someone who can't open the other one.
- **One event for each change.** The task history already written by the database feeds the Inbox, emails, automations and Slack, so these can't disagree. An automation never sets off another one.
- **Our own words and look.** "Requests" for intake, "Goals" for initiatives, "Teams" for teamspaces.

## What has to be in place first

| Need | For | Decision |
|---|---|---|
| A text editor library | Step 1 | Tiptap, the free parts only (all MIT licensed, checked 2026-12-30). To be checked for size and phone use in step 1 |
| More room for files | Before pictures in descriptions are widely used | Files sit in the database, 300 MB per agency. They move to file storage, which has a small monthly cost. The owner chooses when step 1 is designed |
| Email that can be received | Step 5 | A receiving address per project. The mail service is chosen in step 5 |
| Live editing by two people | Step 8 | A small extra service on our server. Until then, a page warns when someone else is editing it |

## Done when

- Every row marked for steps 1 to 9 is live or has been dropped by the owner.
- A new agency can create a project and a first task without meeting a setting.
- A project with 1,000 tasks opens and drags without a visible delay in every layout.
- Quoting and billing tests pass after each step.
