import assert from "node:assert/strict";
import { test } from "node:test";
import { batchesOf, docOf, fieldOf, hoursOf, kindOf, leftOut, listOf, matchPeople, planOf, readMove, readText, sourceOf, type Choices, type Found } from "../src/lib/moveIn.ts";
import { zipSync } from "fflate";
import { readNotionZip } from "../src/lib/moveZip.ts";
import { wordsOf } from "../src/lib/rich.ts";

const how = { zone: "America/New_York", dayFirst: false, file: "Spring launch (1).csv" };
const cell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const sheet = (head: string, ...rows: Record<string, string>[]) => { const h = head.split(","); return [head, ...rows.map((r) => h.map((c) => cell(r[c.trim()] ?? "")).join(","))].join("\r\n"); };
const all = (f: Found, more: Partial<Choices> = {}): Choices => ({ projects: Object.fromEntries(f.projects.map((p) => [p.key, { on: true, name: p.name, company: null }])), people: {}, kinds: {}, fields: true, ...more });

const CLICKUP = " Task ID, Task Custom ID, Task Name, Task Content, Status, Date Created, Date Created Text, Due Date, Due Date Text, Start Date, Start Date Text, Parent ID, Attachments, Assignees, Tags, Priority, List Name, Folder Name, Space Name, Time Estimated, Time Estimated Text, Checklists, Comments, Assigned Comments, Time Spent, Time Spent Text, Rolled Up Time, Rolled Up Time Text";
const clickup = sheet(CLICKUP,
  { "Task ID": "2", "Task Name": "Logo", Status: "complete", "Parent ID": "1", "List Name": "Website", "Folder Name": "hidden", "Space Name": "Harbor Law", Assignees: "[]", Priority: "null", "Due Date": "null" },
  { "Task ID": "1", "Task Name": "Header, blue", "Task Content": "First line\\nSecond line", Status: "in review", "Date Created": "1764583200000", "Due Date": "1767430800000", "Start Date": "1767258000000", "Parent ID": "null", Attachments: '[{"title":"a.png","url":"https://t1.p.clickup-attachments.com/a.png"}]', Assignees: "[Dana Reyes,Ira Fox]", Tags: "[web,urgent fix]", Priority: "2", "List Name": "Website", "Folder Name": "hidden", "Space Name": "Harbor Law", "Time Estimated": "5400000", Checklists: '{"Before launch":["Check links","Tell the client"]}', Comments: '[{"by":"dana@agency.com","date":"1764669600000","text":"Looks good"},{"by":"Guest","date":"x","text":"Two\\\\nlines"}]' },
  { "Task ID": "3", "Task Name": "Ads", Status: "to do", "List Name": "Website", "Folder Name": "Ads", "Space Name": "Blue Fern" },
);

test("a ClickUp export", () => {
  const f = readMove(readText(`\uFEFF${clickup}`), how);
  assert.equal(f.source, "clickup");
  assert.deepEqual(f.projects.map((p) => [p.name, p.place, p.tasks]), [["Website", "Harbor Law", 2], ["Website", "Blue Fern / Ads", 1]]);
  const t = f.tasks.find((x) => x.key === "1")!;
  assert.deepEqual([t.title, t.text, t.status, t.created, t.start, t.due, t.people, t.labels, t.priority, t.estimate, t.up], ["Header, blue", "First line\nSecond line", "in review", "2025-12-01T10:00:00.000Z", "2026-01-01", "2026-01-03", ["Dana Reyes", "Ira Fox"], ["web", "urgent fix"], "high", 1.5, null]);
  assert.deepEqual(t.links, [{ url: "https://t1.p.clickup-attachments.com/a.png", title: "a.png" }]);
  assert.deepEqual(t.checks, [{ name: "Before launch", items: [{ text: "Check links", done: false }, { text: "Tell the client", done: false }] }]);
  assert.deepEqual(t.said.map((s) => [s.text, s.by, s.at]), [["Looks good", "dana@agency.com", "2025-12-02T10:00:00.000Z"], ["Two\nlines", "Guest", null]]);
  assert.deepEqual(f.statuses.map((s) => [s.name, s.kind]), [["complete", "done"], ["in review", "doing"], ["to do", "todo"]]);
  assert.deepEqual(f.fields, []);
});

test("a ClickUp list has the agency's own fields, and dates in words", () => {
  const f = readMove(readText(sheet("Task Name,Status,Due Date,Time Estimate,Budget (currency),Kind (drop down),Live (checkbox)", { "Task Name": "A", Status: "Open", "Due Date": "12/16/2026, 4:00:00 AM GMT+5:30", "Time Estimate": "10h 5m", "Budget (currency)": "$1,200.50", "Kind (drop down)": "Design", "Live (checkbox)": "true" }, { "Task Name": "B", Status: "Open", "Due Date": "Friday, December 18th 2026, 4:00 am", "Kind (drop down)": "Copy", "Live (checkbox)": "false" })), how);
  assert.deepEqual(f.tasks.map((t) => [t.project, t.due, t.estimate]), [["\n\nSpring launch", "2026-12-16", 10.08], ["\n\nSpring launch", "2026-12-18", null]]);
  const p = planOf(f, all(f), how.zone);
  assert.deepEqual(p.projects[0]!.fields.map((x) => [x.name, x.kind]), [["Budget", "number"], ["Kind", "choice"], ["Live", "yes"]]);
  assert.deepEqual(p.rows.map((r) => r.fields), [{ f0: 1200.5, f1: "opt-000", f2: true }, { f1: "opt-001" }]);
  assert.deepEqual(planOf(f, all(f, { fields: false }), how.zone).projects[0]!.fields, []);
});

const ASANA = "Task ID,Created At,Completed At,Last Modified,Name,Section/Column,Assignee,Assignee Email,Start Date,Due Date,Tags,Notes,Projects,Parent task,Blocked By (Dependencies),Blocking (Dependencies),Effort";
const asana = sheet(ASANA,
  { "Task ID": "10", "Created At": "2025-12-01", Name: "Build homepage", "Section/Column": "Design phase", Assignee: "Dana Reyes", "Assignee Email": "dana@agency.com", "Start Date": "2026-01-02", "Due Date": "2026-01-09", Tags: "web,copy", Notes: "Homepage\nbuild.", Projects: "Garden, Events", Effort: "Large" },
  { "Task ID": "11", "Created At": "2025-12-01", "Completed At": "2025-12-05", Name: "Pick photos", "Parent task": "Build homepage" },
  { "Task ID": "12", "Created At": "2025-12-01", Name: "Launch", "Section/Column": "(no section)", Projects: "Garden", "Blocked By (Dependencies)": "Build homepage" },
  { "Task ID": "13", "Created At": "2025-12-01", "Completed At": "2025-12-05", Name: "Kickoff", "Section/Column": "Design phase", Projects: "Garden", "Blocking (Dependencies)": "Launch,Gone" },
);

test("an Asana export", () => {
  const f = readMove(readText(asana), how);
  assert.equal(f.source, "asana");
  assert.deepEqual(f.projects.map((p) => [p.name, p.tasks]), [["Garden", 4]]);
  assert.deepEqual(f.tasks.map((t) => [t.key, t.up, t.status, t.done?.slice(0, 10) ?? null]), [["10", null, "Design phase", null], ["11", "10", "Done", "2025-12-05"], ["12", null, "To do", null], ["13", null, "Done", "2025-12-05"]]);
  assert.deepEqual([f.tasks[0]!.text, f.tasks[0]!.labels, f.tasks[0]!.start, f.tasks[0]!.due, f.tasks[0]!.extra], ["Homepage\nbuild.", ["web", "copy"], "2026-01-02", "2026-01-09", { Effort: "Large" }]);
  assert.deepEqual(f.people.map((p) => [p.name, p.email, p.tasks]), [["Dana Reyes", "dana@agency.com", 1]]);
  const p = planOf(f, all(f), how.zone);
  assert.deepEqual(p.projects[0]!.states.map((s) => [s.name, s.kind]), [["Design phase", "todo"], ["To do", "todo"], ["Done", "done"]]);
  assert.deepEqual(p.ties, [["10", "12"], ["13", "12"]]);
  assert.deepEqual(p.rows.map((r) => r.key), ["10", "12", "13", "11"], "a parent comes first");
});

test("an Asana export with several projects", () => {
  const f = readMove(readText(sheet(ASANA, { "Task ID": "1", Name: "A", Projects: "Garden" }, { "Task ID": "2", Name: "B", Projects: "Law, Order & Co" }, { "Task ID": "3", Name: "C", Projects: "Events, Garden" }, { "Task ID": "4", Name: "D", "Parent task": "C" }, { "Task ID": "5", Name: "E" })), how);
  assert.deepEqual(f.tasks.map((t) => t.project), ["Garden", "Law", "Garden", "Garden", "Spring launch"]);
});

test("files from somewhere else are turned away", () => {
  assert.equal(sourceOf(["Name", "Email"]), null);
  assert.throws(() => readMove(readText("Name,Email\nDana,dana@x.com"), how), /isn't a task export/);
  assert.throws(() => readMove(readText(ASANA), how), /No tasks/);
});

test("people are matched by email, then by a name only one of them has", () => {
  const team = [{ id: "d", email: "dana.reyes@agency.com" }, { id: "i", email: "ira@agency.com" }, { id: "m1", email: "max.a@agency.com" }, { id: "m2", email: "max.b@agency.com" }];
  const people = [["Dana Reyes", ""], ["Ira Fox", ""], ["Max", ""], ["Someone", "IRA@agency.com"], ["Dana Reyes", "dana@old.com"]].map(([name, email], i) => ({ key: `${i}`, name: name!, email: email!, tasks: 1 }));
  assert.deepEqual(matchPeople(people, team), { 0: "d", 1: "i", 2: null, 3: "i", 4: null });
});

test("cells and names", () => {
  assert.deepEqual([listOf("[]"), listOf("null"), listOf("[a, b,a]"), listOf('["a, b","c"]')], [[], [], ["a", "b"], ["a, b", "c"]]);
  assert.deepEqual(["3600000", "10:30", "1d 2h", "", "0"].map(hoursOf), [1, 10.5, 10, null, null]);
  assert.deepEqual(["To do", "Open", "In progress", "Waiting on client", "Not started", "Ready for review", "Complete", "Closed", "Cancelled", "Backlog"].map(kindOf), ["todo", "todo", "doing", "doing", "todo", "doing", "done", "done", "cancelled", "backlog"]);
  assert.deepEqual([["1", "2"], ["2026-01-02"], ["https://a.co/x"], ["true", "false"], ["a long sentence here", "another one", "third", "fourth"], ["007", "12", "007", "x y"]].map((v) => fieldOf("x", "", v).kind), ["number", "date", "link", "yes", "text", "choice"]);
  assert.equal(fieldOf("x", "short text", ["12"]).kind, "text");
});

test("a text keeps its lists and ticks", () => {
  const d = docOf("# Plan\nHello\n\n- one\n- two\n1. first\n[x] ticked\n- [ ] open\n\n", [{ name: "Launch", items: [{ text: "Go", done: true }] }])!;
  assert.deepEqual(d.content!.map((n) => [n.type, n.content?.length ?? 0]), [["heading", 1], ["paragraph", 1], ["paragraph", 0], ["bulletList", 2], ["orderedList", 1], ["taskList", 2], ["heading", 1], ["taskList", 1]]);
  assert.equal(wordsOf(d.content![6]!), "Launch");
  assert.equal(docOf(" \n"), null);
});

test("tasks inside each other in a circle, and too deep, still come in", () => {
  const rows = [{ "Task ID": "a", "Task Name": "A", "Parent ID": "b" }, { "Task ID": "b", "Task Name": "B", "Parent ID": "a" }, ...Array.from({ length: 25 }, (_, i) => ({ "Task ID": `n${i}`, "Task Name": `N${i}`, "Parent ID": i ? `n${i - 1}` : "gone" }))];
  const f = readMove(readText(sheet(CLICKUP, ...rows)), how), p = planOf(f, all(f), how.zone), seen = new Set<unknown>();
  for (const r of p.rows) { assert.ok(!r.up || seen.has(r.up), String(r.key)); seen.add(r.key); }
  assert.equal(p.rows.length, 27);
  assert.deepEqual(p.rows.filter((r) => !r.up).map((r) => r.key).sort(), ["b", "n0", "n20"]);
});

test("a project has 20 columns at most, and no task is lost", () => {
  const f = readMove(readText(sheet(CLICKUP, ...Array.from({ length: 30 }, (_, i) => ({ "Task ID": `${i}`, "Task Name": `T${i}`, Status: `Step ${i}` })), { "Task ID": "x", "Task Name": "X", Status: "Closed" })), how), p = planOf(f, all(f, { kinds: { closed: "done" } }), how.zone);
  assert.ok(p.projects[0]!.states.length <= 20);
  const keys = new Set(p.projects[0]!.states.map((s) => s.key));
  assert.ok(p.rows.every((r) => keys.has(String(r.state))));
  assert.equal(p.projects[0]!.states.filter((s) => s.kind === "done").length, 1);
});

test("only chosen projects go, in batches", () => {
  const f = readMove(readText(clickup), how), c = all(f, { people: { "Dana Reyes": "d", "Ira Fox": null } });
  c.projects[f.projects[1]!.key]!.on = false;
  const p = planOf(f, c, how.zone);
  assert.deepEqual([p.projects.length, p.rows.map((r) => r.key), p.rows[0]!.assignees, p.projects[0]!.people], [1, ["1", "2"], ["d"], ["d"]]);
  assert.deepEqual((p.rows[0]!.comments as { text: string }[]).map((x) => x.text), ["Dana: Looks good", "Guest: Two\nlines"]);
  assert.deepEqual(batchesOf(Array.from({ length: 450 }, (_, key) => ({ key }))).map((b) => b.length), [200, 200, 50]);
  assert.deepEqual(batchesOf([{ t: "x".repeat(900) }, { t: "x".repeat(900) }], 200, 1000).length, 2);
});

test("odd values never stop a whole batch", () => {
  const long = "x".repeat(70);
  const f = readMove(readText(sheet(`${CLICKUP},Budget (currency),Budget (number),A (long text),B (long text)`,
    { "Task ID": "1", "Task Name": `${"a".repeat(299)}😀 more`, Status: `${long} one`, "Due Date": "2026-02-30", "Start Date": "0000-00-00", "Task Content": "a\0b", "Budget (currency)": "$5", "Budget (number)": "7", "A (long text)": "y".repeat(6000), "B (long text)": "ok" },
    { "Task ID": "2", "Task Name": "B", Status: `${long} two`, "Task Content": Array.from({ length: 6000 }, (_, i) => `- i ${i}`).join("\n") },
    { "Task ID": "3", "Task Name": "C", Status: `${long} three`, Tags: `[${Array.from({ length: 15 }, (_, i) => `t${i}`).join(",")}]` })), how);
  const p = planOf(f, all(f), how.zone), sent = JSON.stringify(p), [a, b, c] = p.rows as Record<string, never>[];
  assert.equal(new Set(p.projects[0]!.states.map((s) => s.name)).size, p.projects[0]!.states.length);
  assert.ok(p.projects[0]!.states.every((s) => s.name.length <= 60));
  assert.ok(!/\\u0000|\\ud83d/.test(sent) && !/\p{Surrogate}/u.test(sent));
  assert.deepEqual([a!.due_at, a!.start_on], [undefined, undefined]);
  assert.deepEqual(p.projects[0]!.fields.map((x) => x.name), ["Budget", "Budget 2", "A", "B"]);
  assert.deepEqual(a!.fields, { f0: 5, f1: 7, f3: "ok" });
  assert.match(JSON.stringify(a!.doc), /A: yyy/, "too long for a field, so it's in the description");
  assert.ok(JSON.stringify(b!.doc).length < 280_000 && /i 5999/.test(JSON.stringify(b!.doc)));
  assert.equal((c!.labels as string[]).length, 12);
  assert.deepEqual(leftOut(f), ["1 task has more than 12 labels. The first 12 come in."]);
});

test("codes and long IDs aren't numbers", () => {
  assert.deepEqual([["Q1", "Q2"], ["A-1"], ["+15551234567"], ["1.200"], ["120210000000000120"], ["$1,200", "-3.5"]].map((v) => fieldOf("x", "", v).kind === "number"), [false, false, false, false, false, true]);
  assert.equal(fieldOf("x", "currency", ["CHF 12"]).kind, "number");
});

test("days keep their day, whichever way they're written", () => {
  const f = readMove(readText(sheet("Task Name,Status,Date Created,Date Closed,Due Date", { "Task Name": "A", Status: "Closed", "Date Created": "03/04/2026", "Date Closed": "13/04/2026", "Due Date": "03/04/2026" }, { "Task Name": "B", Status: "Closed", "Date Created": "2026-04-03" })), how);
  assert.deepEqual(f.tasks.map((t) => [t.created, t.done, t.due]), [["2026-04-03T12:00:00.000Z", "2026-04-13T12:00:00.000Z", "2026-04-03"], ["2026-04-03T12:00:00.000Z", null, null]]);
  assert.deepEqual(leftOut(f), ["1 finished task has no finish date in the file, so today is used."]);
});

test("an Asana section with a finished sound can still hold open tasks", () => {
  const f = readMove(readText(sheet(`${ASANA},Priority`, { "Task ID": "1", Name: "A", "Section/Column": "Live sites", Priority: "Must have" }, { "Task ID": "2", Name: "B", "Section/Column": "Live sites", "Completed At": "2025-12-05", Priority: "High" }, { "Task ID": "3", Name: "C", "Section/Column": "Done" }, { "Task ID": "4", Name: "D", "Section/Column": "Done", "Completed At": "2025-12-05" })), how);
  assert.deepEqual(f.statuses.map((s) => [s.name, s.kind, s.tasks]), [["Live sites", "doing", 1], ["Done", "done", 3]]);
  assert.deepEqual(f.tasks.map((t) => [t.priority, t.extra.Priority]), [["none", "Must have"], ["high", "High"], ["none", undefined], ["none", undefined]]);
  // Someone says Done is for open tasks: the ticked ones stay finished.
  const p = planOf(f, all(f, { kinds: { done: "doing", "live sites": "doing" } }), how.zone), kind = (s: unknown) => p.projects[0]!.states.find((x) => x.key === s)!.kind;
  assert.deepEqual(p.rows.map((r) => kind(r.state)), ["doing", "done", "doing", "done"]);
});

test("a comment is by whoever has its email on the team", () => {
  const f = readMove(readText(clickup), how), p = planOf(f, all(f, { team: [{ id: "d", email: "Dana@agency.com" }] }), how.zone);
  assert.deepEqual((p.rows.find((r) => r.key === "1")!.comments as { by?: string; text: string }[])[0], { by: "d", text: "Looks good", at: "2025-12-02T10:00:00.000Z" });
});

const csv = (...rows: string[][]) => rows.map((r) => r.map(cell).join(",")).join("\r\n");
test("a Jira export, with a column for each label and comment", () => {
  const f = readMove(readText(csv(
    ["Summary", "Issue key", "Issue id", "Issue Type", "Status", "Project key", "Project name", "Priority", "Resolution", "Assignee", "Assignee Id", "Created", "Updated", "Resolved", "Due Date", "Labels", "Labels", "Description", "Original Estimate", "Outward issue link (Blocks)", "Attachment", "Custom field (Story Points)", "Custom field (Rank)", "Comment", "Comment", "Parent", "Parent key", "Status Category"],
    ["Website", "HL-1", "1001", "Epic", "Waiting on Harbor", "HL", "Harbor Law", "Highest", "", "Dana Reyes", "5b1:aa", "12/Jan/26 3:04 PM", "12/Jan/26 3:04 PM", "", "20/Feb/26 12:00 AM", "web", "2026", "h2. Goals\n* Fast\n* *Clear*\n# One\n[Brief|https://x.com/b]", "5400", "HL-2", "12/Jan/26 3:10 PM;5b1:aa;logo.png;https://a.atlassian.net/rest/api/3/attachment/content/1", "5", "0|i000", "13/Jan/26 9:00 AM;5b1:aa;See {color:red}this{color}; now", "14/Jan/26 9:00 AM;9c:zz;Fine", "", "", "In Progress"],
    ["Logo", "HL-2", "1002", "Task", "Shipped", "HL", "Harbor Law", "Medium", "Done", "", "", "2026-01-12 15:04", "2026-01-15 10:00", "15/Jan/26 10:00 AM", "", "", "", "", "", "", "", "", "0|i001", "", "", "1001", "HL-1", "Done"],
    ["Old", "HL-3", "1003", "Task", "Won't do", "HL", "Harbor Law", "Lowest", "Won't Do", "", "", "12/Jan/26 3:04 PM", "", "15/Jan/26 10:00 AM", "", "", "", "", "", "", "", "", "", "", "", "", "", "Done"],
  )), { ...how, file: "Jira (12).csv" });
  assert.equal(f.source, "jira");
  assert.deepEqual(f.projects.map((p) => [p.name, p.place, p.tasks]), [["Harbor Law", "HL", 3]]);
  const [a, b, c] = f.tasks;
  assert.deepEqual([a!.title, a!.due, a!.people, a!.labels, a!.priority, a!.estimate, a!.created?.slice(0, 10)], ["Website", "2026-02-20", ["Dana Reyes"], ["web", "2026"], "urgent", 1.5, "2026-01-12"]);
  assert.equal(a!.text, "## Goals\n- Fast\n- Clear\n1. One\nBrief (https://x.com/b)");
  assert.deepEqual(a!.links, [{ url: "https://a.atlassian.net/rest/api/3/attachment/content/1", title: "logo.png" }]);
  assert.deepEqual(a!.said.map((s) => [s.text, s.by, s.at?.slice(0, 10)]), [["See this; now", "Dana Reyes", "2026-01-13"], ["Fine", "", "2026-01-14"]]);
  assert.deepEqual([b!.up, b!.after, b!.closed, b!.done?.slice(0, 10), c!.closed, c!.done?.slice(0, 10)], ["HL-1", ["HL-1"], true, "2026-01-15", false, "2026-01-15"]);
  assert.deepEqual(f.statuses.map((s) => [s.name, s.kind]), [["Waiting on Harbor", "doing"], ["Shipped", "done"], ["Won't do", "cancelled"]]);
  assert.deepEqual(f.fields.map((x) => x.name), ["Issue Type", "Story Points"]);
});

test("comments in a Jira export with the day first", () => {
  const f = readMove(readText(csv(["Summary", "Issue key", "Issue id", "Issue Type", "Status", "Project key", "Project name", "Created", "Comment", "Comment"],
    ["Menu", "HL-1", "1", "Task", "Open", "HL", "Harbor", "05/02/2026 10:00", "03/02/2026 09:30;5b1;First", "25/02/2026 09:30;5b1;Second"])), { ...how, dayFirst: false });
  assert.deepEqual(f.tasks[0]!.said.map((s) => [s.text, s.at?.slice(0, 10)]), [["First", "2026-02-03"], ["Second", "2026-02-25"]]);
  assert.equal(f.tasks[0]!.created?.slice(0, 10), "2026-02-05", "a comment's date settles the order for all of them");
});

test("a Linear export", () => {
  const f = readMove(readText(csv(
    ["ID", "Team", "Title", "Description", "Status", "Estimate", "Priority", "Project ID", "Project", "Creator", "Assignee", "Labels", "Cycle Number", "Cycle Name", "Created", "Updated", "Started", "Triaged", "Completed", "Canceled", "Archived", "Due Date", "Parent issue", "Initiatives", "Project Milestone ID", "Project Milestone", "Blocks"],
    ["ENG-1", "Studio", "Homepage", "# Goals\n\n- Fast", "In Review", "3", "Urgent", "p1", "Harbor site", "ana@agency.com", "dana@agency.com", "Web, Design", "4", "Cycle 4", "Tue Jan 13 2026 02:30:00 GMT+0000 (Coordinated Universal Time)", "", "", "", "", "", "", "2026-02-20", "", "", "", "Launch", "ENG-2"],
    ["ENG-2", "Studio", "Logo", "", "Live", "", "No priority", "", "", "", "", "", "", "", "2026-01-12T10:00:00.000Z", "", "", "", "2026-01-15T10:00:00.000Z", "", "", "", "ENG-1", "", "", "", ""],
    ["ENG-3", "Studio", "Copy of it", "", "Duplicate", "", "Low", "", "", "", "", "", "", "", "2026-01-12T10:00:00.000Z", "", "", "", "", "2026-01-15T10:00:00.000Z", "", "", "", "", "", "", ""],
  )), how);
  assert.equal(f.source, "linear");
  assert.deepEqual(f.projects.map((p) => [p.name, p.place, p.tasks]), [["Harbor site", "Studio", 1], ["Studio", "", 2]]);
  const [a, b] = f.tasks;
  assert.deepEqual([a!.due, a!.people, a!.labels, a!.priority, a!.created, b!.up, b!.after, b!.done, b!.priority], ["2026-02-20", ["dana@agency.com"], ["Web", "Design"], "urgent", "2026-01-13T02:30:00.000Z", "ENG-1", ["ENG-1"], "2026-01-15T10:00:00.000Z", "none"]);
  assert.deepEqual(f.statuses.map((s) => [s.name, s.kind]), [["In Review", "doing"], ["Live", "done"], ["Duplicate", "cancelled"]]);
  assert.deepEqual(f.fields.map((x) => x.name), ["Estimate", "Cycle Name", "Project Milestone"]);
});

const ID = "1f0e2d3c4b5a69788796a5b4c3d2e1f0";
test("a Notion export, from its ZIP", () => {
  const enc = (s: string) => new TextEncoder().encode(s), link = (n: string) => `${n} (https://www.notion.so/${n.replace(/\W+/g, "-")}-${ID}?pvs=21)`;
  const head = ["Name", "Status", "Assign", "Due", "Priority", "Tags", "Project", "Parent item", "Sub-item", "Blocked by", "Budget", "Live?"];
  const rows = [["Homepage", "In progress", "Dana Reyes, Ira Fox", "January 12, 2026 → January 20, 2026", "🔴 High", "Web, Q1", link("Harbor, Law"), "", link("Logo"), "", "$1,200", "Yes"], ["Logo", "Done", "", "February 3, 2026 9:00 AM (EST)", "", "", link("Harbor, Law"), link("Homepage"), "", link("Homepage"), "", "No"], ["Loose", "", "", "", "", "", "", "", "", "", "", "No"]];
  const inner = zipSync({
    [`Private & Shared/Tasks ${ID}.csv`]: enc(csv(head.slice(0, 2), rows[0]!.slice(0, 2))), [`Private & Shared/Tasks ${ID}_all.csv`]: enc(`\uFEFF${csv(head, ...rows)}`),
    [`Private & Shared/Tasks ${ID}/Homepage ${ID}.md`]: enc("# Homepage\n\nStatus: In progress\nAssign: Dana Reyes, Ira Fox\n\nWhat we agreed:\n\n- Fast"), [`Private & Shared/Ideas ${ID}_all.csv`]: enc(csv(["Name", "Status"], ["One", "New"])), "Private & Shared/Clients.csv": enc(csv(["Name", "Email"], ["a", "b"])),
  });
  const z = readNotionZip(zipSync({ "ExportBlock-1-Part-1.zip": inner }));
  assert.deepEqual([z.file, z.others, z.pages.get("Homepage")], ["Tasks", ["Ideas"], "What we agreed:\n\n- Fast"]);
  const f = { ...readMove(z.grid, { ...how, file: z.file, pages: z.pages }), others: z.others };
  assert.equal(f.source, "notion");
  assert.deepEqual(f.projects.map((p) => [p.name, p.place, p.tasks]), [["Harbor, Law", "Tasks", 2], ["Tasks", "", 1]]);
  const [a, b] = f.tasks;
  assert.deepEqual([a!.start, a!.due, a!.people, a!.priority, a!.labels, a!.text], ["2026-01-12", "2026-01-20", ["Dana Reyes", "Ira Fox"], "high", ["Web", "Q1"], "What we agreed:\n\n- Fast"]);
  assert.deepEqual([b!.up, b!.after, b!.due, b!.closed], [a!.key, [a!.key], "2026-02-03", true]);
  const p = planOf(f, all(f), how.zone);
  assert.deepEqual(p.projects[0]!.fields.map((x) => [x.name, x.kind]), [["Budget", "number"], ["Live?", "yes"]]);
  assert.match(leftOut(f, all(f)).join(" "), /more tables: Ideas/);
  assert.throws(() => readNotionZip(zipSync({ "a.md": enc("# a") })), /No tasks found/);
});
test("a table with only a tick, and a table without tasks", () => {
  const f = readMove(readText(csv(["Task", "Done", "Date"], ["Call Dana", "Yes", "2026/01/12"], ["Send it", "No", ""])), { ...how, file: `Things ${ID}_all.csv` });
  assert.deepEqual([f.source, f.projects[0]!.name, f.tasks.map((t) => [t.status, t.closed, t.due])], ["notion", "Things", [["Done", true, "2026-01-12"], ["To do", false, null]]]);
  assert.equal(sourceOf(["Name", "Email"]), null);
});

test("Notion pages with one name, and a first line that looks like a property", () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  const z = readNotionZip(zipSync({
    [`Tasks ${ID}_all.csv`]: enc(csv(["Name", "Status"], ["Call", "To do"], ["Call", "Done"], ["Plan", "To do"], ["Bare", "To do"])),
    [`Tasks ${ID}/Call ${ID}.md`]: enc("# Call\n\nStatus: To do\n\nFirst"), [`Tasks ${ID}/Call ${ID.replace("1f", "2f")}.md`]: enc("# Call\n\nStatus: Done\n\nSecond"),
    [`Tasks ${ID}/Plan ${ID}.md`]: enc("# Plan\n\nRemember: bring the keys\nand the map"), [`Other ${ID}/Bare ${ID}.md`]: enc("# Bare\n\nFrom somewhere else"),
  }));
  const f = readMove(z.grid, { ...how, file: z.file, pages: z.pages });
  assert.deepEqual(f.tasks.map((t) => t.text), ["", "", "Remember: bring the keys\nand the map", ""]);
  assert.match(leftOut(f).join(" "), /2 tasks have the same name/);
});
test("cancelled tasks keep the day they were closed, and Jira's own dates their time", () => {
  const j = readMove(readText(csv(["Issue key", "Issue id", "Summary", "Status", "Status Category", "Resolved", "Created"], ["A-1", "1", "No", "Cancelled", "Done", "12/Jan/26 3:04 PM", "10/Jan/26 12:30 AM"])), { ...how, file: "j.csv" }).tasks[0]!;
  assert.deepEqual([j.done, j.created], [new Date("2026-01-12T15:04:00").toISOString(), new Date("2026-01-10T00:30:00").toISOString()]);
  const l = readMove(readText(csv(["ID", "Team", "Title", "Status", "Priority", "Completed", "Canceled", "Created"], ["E-1", "Eng", "No", "Canceled", "Low", "", "2026-01-12T10:00:00.000Z", "2026-01-10T10:00:00.000Z"])), { ...how, file: "l.csv" });
  assert.deepEqual([l.tasks[0]!.done, l.statuses[0]!.kind], ["2026-01-12T10:00:00.000Z", "cancelled"]);
});
