# Step 9: Above projects

**Goal:** an agency with more than a few projects sees what they add up to: its own stages for projects, goals that several projects work toward, teams with their own work, and releases that go out together with notes.

**Architecture:** `db/044_above.sql`. A stage belongs to one of the four statuses projects have had from the start, so everything that asks for a status (cycles, repeating tasks, automations) keeps working. Goals hold projects and tasks. A release is one value on a task, like a milestone, but for the whole agency. A team opens the projects linked to it through the one function that decides who sees a project, `project_sees`. A team's pages are a collection of the wiki that only the team opens.

## Decisions

- **Nothing new on screen until it's turned on.** Goals, releases and teams are off for the agency. Owners and admins turn them on in Settings, Projects. They're tabs on the Projects page, so the sidebar stays as long as it is.
- **Stages:** the four of today, until an owner or admin changes them. Then names, order and more of them, 20 at most. Each says which type it is: Planned, Active, On hold or Done. A stage taken away moves its projects to one of the same type, or the closest.
- **Priority and labels** on projects, set by whoever manages the project. Labels are the agency's own list, apart from the ones on tasks, and a new name typed on a project joins it.
- **Projects as a table, board, list, timeline and gallery.** The gallery is for every list with cards of its own, the timeline moves a project's dates.
- **Goals** have a state (Idea, Planned, Active, Reached, Dropped), a lead, dates and a formatted text. A goal takes in projects and single tasks. Progress counts each task once. Health is the worst of the last updates of its open projects.
- **Who changes a goal:** its maker, its lead, owners and admins. Everyone in the agency reads it. Anyone who can open a task can put it in a goal or a release.
- **Private things stay private:** a goal and a release only list and count what the person looking can open, and say how many are left out.
- **Releases** go across projects. A task is in one at most. Release it, and open tasks move to another release or stay. The notes are formatted text, and can start from the list of finished tasks. Tasks of private projects are never put in by themselves.
- **Teams** have members, a lead, projects, views and pages. Owners and admins make them, the lead changes them too. Everyone in a team can open its projects, also private ones, so only someone who manages a private project can link it. Whoever leaves the team loses that again, and is taken off its tasks.
- **A team's pages** are for its members, owners and admins. A team with pages can't be deleted, so they never end up open to everyone.
- **Left out:** comments and files on goals and releases (projects and tasks have them), labels on goals and releases, releases for one project only, a public page with release notes.

## Review focus

1. `project_sees` with a team: nobody sees more than before without a link. Leaving a team, unlinking and deleting one take access away everywhere.
2. Team pages for people outside the team, also through search, links, notices, moving, restoring and a collection that's deleted.
3. Names and counts of private projects in goals and releases.
4. Status and stage never disagree, whichever of the two is written, also when stages change.
5. A small agency that turns nothing on sees the same screens as before.

## Tasks

- [x] **1. Database** with tests, and the new tables in the access test.
- [x] **2. Projects:** stages, priority, labels, timeline, gallery, settings.
- [x] **3. Goals.**
- [x] **4. Releases.**
- [x] **5. Teams.**
- [x] **6. Search, favorites, walk, docs, rehearsal, review.**
