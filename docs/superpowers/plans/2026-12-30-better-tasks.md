# Better tasks: design and plan

Step 1 of `../specs/2026-12-30-project-management-full-design.md`, whose scope is approved. This file says how it's built.

**Goal:** a task holds everything people need to do it, and whoever cares about it hears what changed.

**Architecture:** the database keeps the rules, as in `db/035_projects.sql`. `db/036_better_tasks.sql` adds to it. One editor (Tiptap, MIT) serves descriptions and comments now, and pages later.

## Decisions

- **Formatted text** is the editor's own JSON in a `doc` column. The database rebuilds it from a list of what's allowed (`rich_clean`), so nothing else can be saved, whoever sends it. The plain `description` and comment `body` stay, worked out from `doc`, so old descriptions, search, emails and the assistant keep working. Setting plain text clears `doc`.
- **Two people editing.** Each description has a number that goes up with every change. Saving on an older one is refused and the screen offers both. Working in one text together comes with pages.
- **Description history** keeps the last 50. Changes by one person within 10 minutes are one version.
- **Pictures** are files of the task marked `inline`, made smaller in the browser first. A daily job removes ones nothing points at.
- **Subtasks** go 20 deep and can be in other projects. A task moved to another project takes along the subtasks that were in its own project. The rest stay where they are.
- **Labels** become rows with a color, order and group. Tasks still hold names, so views, filters and pasting work as before. A new name typed on a task makes a label. Renaming one renames it on every task.
- **Relations** are read through one function. A task someone can't open shows as "Private task", without its title, number or project.
- **Trash.** A deleted task goes to the trash with its subtasks as one item, for 60 days. The row policy hides it, so no list, count or link can show it by mistake. Members restore what they deleted, owners and admins everything.
- **Archive** is for closed tasks. An archived one can only be read until it's restored.
- **Drafts** are a table of their own that only their author reads, so a draft never shows up on a board or uses a number.
- **Inbox.** One unread line per task and kind of news, which collects what follows. Assigned and mentioned always arrive. The rest goes to followers. Creating, being assigned, being mentioned and commenting all follow a task. Someone who stops following stays out until they follow again.
- **Emails** stay as they are for assigned and mentioned. Due reminders start on. Comments, status and other changes start off, so nobody gets more email than today without asking.
- **Votes** are thumbs up and down, one per person. The other reactions are free.

## Review focus

1. A member who isn't in a private project looks for its tasks through relations, subtasks, labels, the Inbox, the trash or a copy: gets nothing but "Private task".
2. A description with scripts, unknown parts or a `javascript:` link: they're gone before it's saved.
3. A task put inside its own subtask, or two tasks inside each other: refused.
4. A parent goes to the trash, then its project's columns change, a teammate leaves, and it's restored: it comes back whole, in a column that exists.
5. The same label in two spellings before the update: one label after it, on every task that had either.

## Tasks

- [ ] **1. Database.** `db/036_better_tasks.sql`, `tests/live/tasks.test.mjs`.
- [ ] **2. Editor.** `src/lib/rich.ts` with tests, `src/components/rich/`.
- [ ] **3. Open task.** Description with history, subtasks, relations, links, reactions, replies, follow, copy, archive, three ways to open it.
- [ ] **4. New task.** Drafts, create another, prefilled links, default assignee.
- [ ] **5. Lists.** Labels with color, blocked, labels in settings, edit many, drafts, archive and trash pages.
- [ ] **6. Inbox and emails.** `/inbox`, the count in the sidebar, switches, due reminders.
- [ ] **7. Walk, docs, rehearsal.** `dev/walk-tasks.mjs`, `docs/logic.md` section 35, moving a database with real-looking data from 035 to 036.
