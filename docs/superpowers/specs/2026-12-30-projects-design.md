# Projects: design

Status: approved on 2026-12-30. Step 1 is live. The rest is replaced by `2026-12-30-project-management-full-design.md` once that is approved.

## Why

Agencies sell and bill in Flexmatica, then do the work in ClickUp or Asana. Projects lets them run the work here too. The features follow Plane (plane.so), read from its public guides only.

**Goals**

- An agency can plan and track all its work here, for clients and for itself.
- What was sold can become tasks without retyping.
- Hours can be compared with what was planned.
- A client can see progress without an account.

**Not in this version:** Gantt timeline and dependencies, wiki pages, automations, GitHub links, custom task types, custom roles, story points.

**Would make it a failure:** forcing a project structure on an agency, slowing down quoting and billing, or showing a client something private.

**Clean-room rule:** Plane is AGPL. Nobody working on this opens its source, and no code, text, icons or styling comes from it. Our own look (`docs/logic.md`, sections 13 to 15) applies.

## Approaches

| Approach | Trade-off |
|---|---|
| **Build inside Flexmatica (chosen by the owner)** | More of our own work, but one login, one database and one design |
| Fork Plane | Fast start, but AGPL applies to the whole app, with a second stack to run |
| Connect to ClickUp or Asana | Least work, but agencies still pay for and switch between two tools |

## Projects

- Anyone on the team can create a project, at any time, as many as they want.
- **Client is optional.** One client can have any number of projects. An internal project has none.
- Nothing is created automatically unless someone chose it (see Quotes).
- Fields: name, client, description, lead, members, start and due date, color, state (Planned, Active, On hold, Completed), archived.
- The **Projects** list works like the other lists: filters, groups, saved views, and grouping by client. A client's page gets a Projects tab.
- **Access:** open to the whole team, or private to its members. Owners and admins see every project. This is enforced in the database.
- **New project:** blank, from a template, or as a copy of another project.
- Archiving hides a project and keeps it. Deleting asks first and can be undone for a moment, like other lists. A project with logged hours can only be archived.

## Tasks

- Each project has its own columns. It starts with Backlog, To do, In progress, Review and Done. Each column belongs to a kind (backlog, to do, in progress, done, cancelled), so progress works whatever the names are.
- Task fields: title, description, status, priority (none, low, medium, high, urgent), assignees, labels, start and due date, estimate in hours, subtasks (one level), files, comments with @mentions, and a history of changes.
- A task has a short number, such as WEB-12, from the project's key.
- **Views:** board, list and calendar, with filters, grouping and saved views.
- **My tasks** lists a person's open tasks across all projects by due date. Home's "Tasks due" uses the same list.
- A task can move to another project. It gets a new number, and the old link still opens it.
- Today's client tasks stay where they are, as tasks without a project, and can be moved into one.

## Cycles and milestones

Both are off until a project turns them on.

- **Cycles:** repeating periods of one week, two weeks or a month, or the client's billing month. When one ends, unfinished tasks move to the next. Each cycle shows done, open and hours.
- **Milestones:** a named group of tasks with a due date and its own progress. Several can run at once.
- **Repeating tasks:** daily, weekly, monthly or at the start of each cycle. The copy is made on its day, once.

## Quotes

Always the agency's choice.

- A service can have a task template.
- A quote has a **Project** field: none (the default), a new project, or an existing one of that client.
- Tasks are added once, when billing starts for that quote or the one-time payment arrives. A repeated Stripe message adds nothing twice.
- A problem here never stops a signature or a payment.
- Paused or ended billing pauses the repeating tasks that came from that quote. Everything else carries on.

## Time

- A timer, or hours typed in by hand, on a task, with a note and a billable tick. One timer runs per person, and it survives closing the browser.
- A project shows planned hours next to logged hours, by service, person and cycle.
- People edit their own entries. Owners and admins edit everyone's.
- Billable hours don't become invoices by themselves in this version. They can be exported.

## Clients

- **Shared page:** each project can have one private link in the agency's brand, off until it's turned on. It can be replaced or closed at once.
- It shows the project's name, progress, and only the tasks marked **Visible to client**: title, status, due date, and comments marked for the client.
- It never shows hours, estimates, priority, private comments, other projects or team email addresses.
- **Requests:** a client can send a request from that page. It waits under Requests until the team accepts it as a task, turns it into a quote for extra work, or declines it with a reason. The daily limits of our forms apply.

## Emails

Assigned to you, mentioned, and a morning summary of tasks due. Each person can turn each one off. Clients get an email only when a request is answered.

## Permissions

| | Owner | Admin | Member |
|---|---|---|---|
| Create projects, and work in open ones | Yes | Yes | Yes |
| Change columns, share with the client | Yes | Yes | Project lead |
| Archive, delete | Yes | Yes | Project lead |
| See private projects | Yes | Yes | Members of it |
| Task templates on services | Yes | Yes | No |

## Build order

Each step can go live by itself.

1. **Projects and tasks:** projects, columns, tasks, board, list, calendar, My tasks, comments, files.
2. **Planning:** cycles, milestones, repeating tasks, project templates.
3. **Quotes:** task templates on services and the Project field.
4. **Time:** timer, entries, planned next to logged.
5. **Clients:** shared page and requests.

## Constraints

- New tables get row rules and a line in `tests/live/access.test.mjs`: one agency can't reach another's projects, and a member can't reach a private project they aren't in.
- A file in `db/` that is live is never changed. New files only.
- The lists, board, saved views, date menus, form limits and email queue we have are reused.
- Files count toward the agency's 300 MB. This may need raising once agencies use it.
- Running cost: nothing new, apart from a few more emails.

## Done when

- One client has three projects at once and an internal project has no client, each with its own columns.
- A board with 1,000 tasks opens and drags without a visible delay.
- A signed quote adds its tasks exactly once, and only when a project was chosen.
- A client's link shows nothing private, also when its address is changed by hand.
- An agency that ignores Projects notices no difference in quoting and billing.

## Left to the builder

Table names, how board order is stored, and the exact layout of screens, within our look and wording.
