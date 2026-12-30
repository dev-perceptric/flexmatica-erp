# Views: design and plan

Step 2 of `../specs/2026-12-30-project-management-full-design.md`, whose scope is approved. This file says how it's built.

**Goal:** everyone sees the work the way they need it, in one project or across all of them, and gets to anything in a few keys.

**Architecture:** the lists already share one set of columns, filters and saved views (`ListTools.tsx`). Each new layout takes the same columns, so a view keeps its filters whichever way it's shown. `db/037_views.sql` keeps the rules. What can be worked out without a screen (moving linked dates, moving cards in a grid) is pure code with tests.

**Correction to the map:** it says ⌘K is there. It isn't: only the list of actions it would read. It's built here.

## Decisions

- **Timeline.** One row per task, bars from start to due date, by week, month or quarter. A task with one date is a one-day bar. One without dates gets them by dragging across its row. Only the rows on screen are drawn, so 1,000 tasks stay fast.
- **Links between bars.** Three kinds: finish to start (that's "Blocks" from step 1), start to start, finish to finish. Drag from the end of a bar to another bar. Red when the dates don't fit. Two tasks have one link at most, so a pair that's related already says so.
- **Moving a bar pushes what's linked to it**, only as far as needed, through the whole chain, and never pulls anything back. A link that was already red keeps its overlap. All dates save together or none do. Plane has no undo here; ours does. Dates changed in the task itself push nothing.
- **Someone else's private task** never appears in a timeline. A push stops there.
- **Grouping** works by status, priority, person, label or project. A task with two people is in both groups. Dragging it from one to the other swaps that person and keeps the rest.
- **Board rows** are off until picked. Columns and rows can't use the same field.
- **Card fields.** The Fields switches in Display now also work for what a task card shows. Files, links and comments can be counted on it.
- **Order.** A list or board without a sort keeps the order people drag. It's one order per task, the same in every view. With a sort on, dragging only moves between groups.
- **Subtasks** are shown or hidden per view. The board leaves them out unless asked, as today.
- **Calendar** gets weeks, weekends on or off, and dragging to another day.
- **All tasks** (`/tasks/all`) has every task someone can open, with Assigned to me, Created by me and Following ready-made. Projects have their own columns, so status goes by its five kinds. A task dropped on a kind goes to the first column of that kind in its own project. Finished tasks load only when a view asks for them.
- **Views** can be private, shared with some people (to see or to edit), locked, copied, renamed and favorited, on every list in the app. Views made before stay as they are: the whole team sees them. A private view is its owner's alone, also for admins. A locked one is changed only after its owner or an admin unlocks it. Public links to a view come with client pages in step 5.
- **Favorites** are projects and views, in the sidebar, which has no such section until there's one.
- **⌘K** finds clients, people, deals, quotes, invoices, projects, tasks (also by words in the description), comments and views, does things to the open task, and lists what was opened last. Nothing someone can't open is in it, not even its name.
- **Single keys** never work while typing, and one switch turns them off.
- **Notes** are private to whoever writes them, in a panel that opens over any page. Same editor as descriptions.

## Review focus

1. A member looks for a private project's tasks through search, a link in the timeline, All tasks, recent items or a favorite: gets nothing.
2. Links that go in a circle, or a chain of hundreds: a move ends, and quickly.
3. A teammate opens the address of a private view, or changes a locked one through the API: refused.
4. A view saved before this step, on any list: opens exactly as before.
5. A task in two groups is dragged from one to the other, or to the group it's already in: nobody is lost and nobody is there twice.

## Tasks

- [ ] **1. Database.** `db/037_views.sql`, `tests/live/views.test.mjs`, `tests/live/access.test.mjs`.
- [ ] **2. Pure parts.** `src/lib/schedule.ts` (pushing dates), `src/lib/boardOrder.ts` (cells), with tests.
- [ ] **3. Board and grouped list.** One way of dragging for both, rows, card fields, groups by person and label.
- [ ] **4. Calendar and timeline.**
- [ ] **5. All tasks.**
- [ ] **6. Views.** Private, shared, locked, copy, rename, favorites in the sidebar.
- [ ] **7. ⌘K, keys, recent, notes.**
- [ ] **8. Walk, docs, rehearsal, review.** `dev/walk-views.mjs`, `docs/logic.md` section 36, moving a filled database from 036 to 037.
