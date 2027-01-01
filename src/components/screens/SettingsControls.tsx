"use client";

import { useRef, useState } from "react";
import { askConfirm } from "../Dialogs";
import { CheckSquare, Clock, Download, FileIcon, History, Pencil, Play, Plus, ShieldCheck, Tag, Trash } from "../Icons";
import { Modal } from "../Overlay";
import { Sheet } from "../Sheet";
import { Badge, Button, ErrorNote, Field, IconButton, Input, Loading, must, Section, Switch, TextArea, timeAgo, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { TaskPicker } from "./taskBits";
import { changeLines, changeText, OFF, ONLY, type Change, type Controls } from "@/lib/controls";
import { toCsv } from "@/lib/csv";
import { fmtDateTime } from "@/lib/format";
import { plainError, withRetry } from "@/lib/retry";
import { EXAMPLE } from "@/lib/scripts";

type Script = { id: string; name: string; edited_at: string };

/** For owners who want more grip: rules for the whole agency, a log of changes, and own scripts. All off at first. */
export function ControlsSection() {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => (must(await sb.from("controls").select("scripts, log, admins_only").eq("workspace_id", ws.id)) as Controls[])[0] ?? OFF, `${ws.id}:controls`);
  const owner = ws.role === "owner";
  if (!rec.data) return rec.error ? <ErrorNote message={rec.error} /> : <Loading />;
  const c = rec.data;
  // The switch moves at once. Each one sends only itself, so a second press, or another owner, never undoes the first.
  async function put(now: Partial<Controls>, call: () => PromiseLike<{ error: { message: string } | null }>) {
    rec.set((was) => ({ ...(was ?? OFF), ...now }));
    const { error } = await withRetry(call);
    if (error) notify(plainError(error.message, "Couldn't save"));
    rec.reload();
  }
  return (
    <>
      <Section icon={<ShieldCheck />} label="Only owners and admins can">
        <ul className="divide-y divide-line-light">
          {ONLY.map((o) => {
            const on = c.admins_only.includes(o.value);
            return (
              <li key={o.value} className="flex min-h-12 items-center gap-3 py-2">
                <span className="min-w-0 flex-1"><span className="block font-medium">{o.label}</span><span className="block text-[12px] text-muted wrap-anywhere">{o.hint}</span></span>
                <Switch label={o.label} on={on} disabled={!owner} onChange={(to) => void put({ admins_only: to ? [...c.admins_only, o.value] : c.admins_only.filter((x) => x !== o.value) }, () => sb.rpc("controls_rule", { p_ws: ws.id, p_rule: o.value, p_on: to }))} />
              </li>
            );
          })}
        </ul>
        {owner ? null : <p className="pt-2 text-[12px] text-muted">Only an owner can change this page.</p>}
      </Section>
      <Section icon={<History />} label="Change log" actions={<Switch label="Change log" on={c.log} disabled={!owner} onChange={(log) => void put({ log }, () => sb.rpc("controls_set", { p_ws: ws.id, p_log: log }))} />}>
        {c.log ? <Log /> : <p className="text-[13px] text-muted">Keeps who changed roles, sharing, settings, automations and billing, and who deleted what, for a year. Nobody can edit it.</p>}
      </Section>
      <Section icon={<FileIcon />} label="Scripts" actions={<Switch label="Scripts" on={c.scripts} disabled={!owner} onChange={(scripts) => void put({ scripts }, () => sb.rpc("controls_set", { p_ws: ws.id, p_scripts: scripts }))} />}>
        {c.scripts ? <Scripts /> : <p className="text-[13px] text-muted">Lets owners and admins write small pieces of JavaScript that automations run on a task.</p>}
      </Section>
    </>
  );
}

const PAGE = 50;
function Log() {
  const { sb, ws } = useApp();
  const [most, setMost] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const list = useLoad(async () => must(await sb.from("changes").select("id, at, actor, what, did, item, place, was, now").eq("workspace_id", ws.id).order("id", { ascending: false }).limit(most + 1)) as Change[], `${ws.id}:changes:${most}`);
  async function save() {
    setBusy(true);
    try {
      const all: Change[] = [];
      for (let last: number | null = null; ;) {
        let q = sb.from("changes").select("id, at, actor, what, did, item, place, was, now").eq("workspace_id", ws.id).order("id", { ascending: false }).limit(1000);
        if (last !== null) q = q.lt("id", last);
        const some = must(await q) as Change[];
        all.push(...some);
        if (some.length < 1000) break;
        last = some.at(-1)!.id;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\uFEFF" + toCsv([["When", "Who", "What", "Details"], ...all.map((c) => [c.at, c.actor ?? "Flexmatica", changeText(c), changeLines(c).join("\n")])])], { type: "text/csv;charset=utf-8" }));
      a.download = `change-log-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) { notify(plainError(e instanceof Error ? e.message : "", "Couldn't export the log")); }
    setBusy(false);
  }
  if (!list.data) return list.error ? <ErrorNote message={list.error} /> : <Loading />;
  if (!list.data.length) return <p className="text-[13px] text-muted">No changes yet.</p>;
  return (
    <div className="space-y-2">
      <Sheet
        label="Change log"
        min={560}
        cols={[{ label: "Change", icon: <CheckSquare /> }, { label: "Who", icon: <Tag />, width: 200 }, { label: "When", icon: <Clock />, width: 150 }]}
        rows={list.data.slice(0, most).map((c) => ({
          key: String(c.id),
          cells: [
            <span key="w" className="block wrap-anywhere"><span className="block font-medium">{changeText(c)}</span>{changeLines(c).map((l) => <span key={l} className="block text-[12px] text-muted">{l}</span>)}</span>,
            <span key="a" className="wrap-anywhere">{c.actor ?? "Flexmatica"}</span>,
            <span key="t" className="text-muted">{fmtDateTime(c.at)}</span>,
          ],
        }))}
      />
      <div className="flex flex-wrap gap-2">
        {list.data.length > most ? <Button variant="ghost" onClick={() => setMost(most + 200)}>Show more</Button> : null}
        <Button variant="ghost" busy={busy} onClick={() => void save()}><Download size={14} /> Export</Button>
      </div>
    </div>
  );
}

function Scripts() {
  const { sb, ws } = useApp();
  const list = useLoad(async () => must(await sb.from("scripts").select("id, name, edited_at").eq("workspace_id", ws.id).order("name")) as Script[], `${ws.id}:scripts`);
  const [open, setOpen] = useState<Script | "new" | null>(null);
  const [runs, setRuns] = useState<Script | null>(null);
  async function remove(s: Script) {
    if (!(await askConfirm(`Delete “${s.name}”?`, { ok: "Delete", danger: true }))) return;
    const { error } = await withRetry(() => sb.from("scripts").delete().eq("id", s.id));
    if (error) notify(plainError(error.message, "Couldn't delete the script"));
    list.reload();
  }
  if (!list.data) return list.error ? <ErrorNote message={list.error} /> : <Loading />;
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted">Pick a script as the action of an automation, in a project&apos;s settings.</p>
      {list.data.length ? (
        <Sheet
          label="Scripts"
          min={440}
          cols={[{ label: "Script", icon: <FileIcon /> }, { label: "Edited", icon: <Clock />, width: 150 }, { label: "Actions", hideLabel: true, width: 112 }]}
          rows={list.data.map((s) => ({
            key: s.id,
            cells: [
              <span key="n" className="font-medium wrap-anywhere">{s.name}</span>,
              <span key="e" className="text-muted">{timeAgo(s.edited_at)}</span>,
              <span key="x" className="flex justify-end">
                <IconButton label={`Runs of ${s.name}`} className="size-6" onClick={() => setRuns(s)}><History size={13} /></IconButton>
                <IconButton label={`Edit ${s.name}`} className="size-6" onClick={() => setOpen(s)}><Pencil size={13} /></IconButton>
                <IconButton label={`Delete ${s.name}`} align="end" className="size-6 hover:!text-danger" onClick={() => void remove(s)}><Trash size={13} /></IconButton>
              </span>,
            ],
          }))}
        />
      ) : null}
      <Button variant="ghost" onClick={() => setOpen("new")}><Plus size={14} /> New script</Button>
      {open ? <Editor script={open === "new" ? null : open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); list.reload(); }} /> : null}
      {runs ? <Runs script={runs} onClose={() => setRuns(null)} /> : null}
    </div>
  );
}

type Tried = { problem: string | null; log: string[]; changes: string[] };
function Editor({ script, onClose, onSaved }: { script: Script | null; onClose: () => void; onSaved: () => void }) {
  const { sb, ws, session } = useApp();
  const was = useLoad(async () => (script ? (must(await sb.rpc("script_code", { p_id: script.id })) as string) : EXAMPLE), `script:${script?.id ?? "new"}:${script?.edited_at ?? ""}`);
  const [name, setName] = useState(script?.name ?? "");
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [tried, setTried] = useState<(Tried & { task: string }) | null>(null);
  const at = useRef<HTMLSpanElement>(null);
  const code = typed ?? was.data ?? "";
  async function save() {
    if (busy || was.data == null) return;
    if (!name.trim()) return setError("Name required");
    if (!code.trim()) return setError("Write the script first");
    setBusy(true);
    setError("");
    const { error: failed } = await (script ? sb.from("scripts").update({ name, code }).eq("id", script.id) : sb.from("scripts").insert({ workspace_id: ws.id, name, code }));
    setBusy(false);
    if (failed) return setError(plainError(failed.message, "Couldn't save the script"));
    notify("Script saved");
    onSaved();
  }
  async function attempt(task: { id: string; title: string }) {
    setPicking(false);
    setTried(null);
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/scripts", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${(await sb.auth.getSession()).data.session?.access_token ?? session.access_token}` }, body: JSON.stringify({ ws: ws.id, task: task.id, code }) });
      const d = (await res.json()) as Tried & { error?: string };
      if (d.error) setError(d.error); else setTried({ ...d, task: task.title });
    } catch { setError("Couldn't run the script. Please try again."); }
    setBusy(false);
  }
  return (
    <Modal title={script ? "Edit script" : "New script"} wide onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-4">
        <Field icon={<Tag />} label="Name"><Input aria-label="Name" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field icon={<FileIcon />} label="Code">{was.data == null ? <Loading /> : <TextArea aria-label="Code" rows={14} maxLength={20000} spellCheck={false} className="font-mono !text-[13px]" value={code} onChange={(e) => { setTyped(e.target.value); setTried(null); }} />}</Field>
        <details className="text-[13px] text-muted">
          <summary className="cursor-pointer text-ink">What a script can use</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 wrap-anywhere">
            <li><code>task</code>: title, description, status, priority, type, labels, assignees (email addresses), start_on, due_on, done_at, created_on, estimate, milestone, client, subtasks, open_subtasks, project, code, and fields by name, like <code>task.fields[&quot;Budget&quot;]</code>. People in a field are email addresses too.</li>
            <li><code>today</code>, <code>addDays(day, 3)</code> and <code>daysBetween(day, day)</code>. Days are written like 2027-01-31.</li>
            <li><code>set(&quot;status&quot;, &quot;Done&quot;)</code>, also for type, priority, assignees, labels, due, milestone, client, and any field by its name. <code>set(&quot;due&quot;, null)</code> empties one.</li>
            <li><code>comment(&quot;text&quot;)</code>, <code>archive()</code>, and <code>log(anything)</code> for the list of runs</li>
          </ul>
          <p className="mt-2">A script can&apos;t reach the internet or other tasks. It has less than a second to finish.</p>
        </details>
        <span ref={at} className="inline-flex"><Button variant="ghost" disabled={busy || was.data == null} onClick={() => setPicking(true)}><Play size={14} /> Try it on a task</Button></span>
        {picking ? <TaskPicker anchor={at} label="Find a task to try it on" onPick={(t) => void attempt(t)} onClose={() => setPicking(false)} /> : null}
        {tried ? (
          <div role="status" className="space-y-1 rounded-lg bg-canvas px-3 py-2 text-[13px] wrap-anywhere">
            <p className="font-medium">{tried.problem ? "It stopped" : tried.changes.length ? `What it would do to “${tried.task}”` : `It would leave “${tried.task}” as it is`}</p>
            {tried.problem ? <p className="text-danger">{tried.problem}</p> : null}
            {tried.changes.length ? <ul className="list-disc pl-5">{tried.changes.map((c, i) => <li key={i}>{c}</li>)}</ul> : null}
            {tried.log.length ? <pre className="text-[12px] whitespace-pre-wrap text-muted">{tried.log.join("\n")}</pre> : null}
            {tried.problem ? null : <p className="text-[12px] text-muted">Nothing was changed.</p>}
          </div>
        ) : null}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

type Run = { id: number; state: string; problem: string | null; log: string | null; created_at: string; tasks: { id: string; title: string } | null };
function Runs({ script, onClose }: { script: Script; onClose: () => void }) {
  const { sb } = useApp();
  const list = useLoad(async () => must(await sb.from("script_runs").select("id, state, problem, log, created_at, tasks(id, title)").eq("script_id", script.id).order("id", { ascending: false }).limit(100)) as unknown as Run[], `script-runs:${script.id}`);
  return (
    <Modal title={`Runs of ${script.name}`} wide onClose={onClose}>
      {list.error ? <ErrorNote message={list.error} /> : !list.data ? <Loading /> : !list.data.length ? <p className="text-[13px] text-muted">It hasn&apos;t run yet.</p> : (
        <ul className="divide-y divide-line-light text-[13px]">
          {list.data.map((r) => (
            <li key={r.id} className="space-y-1 py-2.5 wrap-anywhere">
              <span className="flex flex-wrap items-center gap-2"><Badge tone={r.state === "failed" ? "red" : r.state === "done" ? "green" : "gray"}>{r.state === "failed" ? "Failed" : r.state === "done" ? "Done" : "Waiting"}</Badge><span className="font-medium">{r.tasks?.title ?? "A deleted task"}</span><span className="text-[12px] text-faint">{timeAgo(r.created_at)}</span></span>
              {r.problem ? <span className="block text-danger">{r.problem}</span> : null}
              {r.log ? <pre className="text-[12px] whitespace-pre-wrap text-muted">{r.log}</pre> : null}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
