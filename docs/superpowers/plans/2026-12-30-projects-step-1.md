# Projects step 1: projects and tasks. Implementation plan

**Goal:** an agency can create any number of projects, with or without a client, and run tasks in them on a board, list and calendar.

**Architecture:** the existing `tasks` table grows, so client tasks and project tasks are one list. Rules live in the database (row policies and guard triggers). The screens reuse `ListTable`, `ViewBar`, `useViews`, `boardPlacer` and `listSaver`.

**Spec:** `docs/superpowers/specs/2026-12-30-projects-design.md`. No Plane source, text, icons or styling.

## Constraints

- New file in `db/` only. The live ones never change.
- Private projects are closed in the database, never only on screen.
- Copy and look follow `docs/logic.md`, sections 13 to 15.
- A problem with a task email never stops the save.

## Review focus

1. A member who isn't in a private project asks for its tasks, comments, files, views or history: gets nothing.
2. Deleting a client with projects: the projects and their tasks stay.
3. A teammate leaves, or an agency is deleted: their tasks lose them, and nothing blocks the delete.
4. A task with subtasks moves to another project: the subtasks go with it and get new numbers.
5. A column with tasks in it is removed, or changes kind: the tasks move, and "done" stays right.

## Tasks

- [ ] **1. Database.** `db/035_projects.sql`, `tests/live/projects.test.mjs`, `test:live` in `package.json`.
  Tables `projects`, `project_members`, `project_states`, `task_comments`, `task_files`, `task_events`, `task_mail`; new columns on `tasks`; `views.project_id`.
  Functions `project_create(p_ws, p_name, p_company, p_private) uuid`, `project_states_save(p_project, p_states jsonb)`, `project_progress(p_ws)`, `can_project(uuid)`, `can_manage_project(uuid)`. `set_cell`, `record_table` and `record_new` learn `project` and `task`.
- [ ] **2. Rules shared by the screens.** `src/lib/projects.ts`, `tests/projects.test.ts`: kinds, statuses, priorities, progress, column edits, mentions.
- [ ] **3. Projects list, project page, columns and members.** `screens/Projects.tsx`, `screens/Project.tsx`, `screens/ProjectSettings.tsx`, routes, sidebar.
- [ ] **4. Task panel.** `screens/TaskSheet.tsx`: fields, description, subtasks, files, comments with @mentions, history.
- [ ] **5. My tasks, Home, client page.** `screens/MyTasks.tsx`, `/tasks`, `/tasks/[id]`, a Projects tab on a client.
- [ ] **6. Emails.** Assigned (grouped for 5 minutes) and mentioned, each with its own switch.
- [ ] **7. Browser walk and docs.** `dev/walk-projects.mjs` on a computer and a phone, 1,000 tasks on a board, `docs/logic.md` section 35, README.
