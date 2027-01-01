"use client";

import Link from "next/link";
import { useState } from "react";
import { Folder } from "../Icons";
import { Select } from "../Select";
import { Button, ErrorNote, must, Property, quiet, Section, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { plainError } from "@/lib/retry";
import type { Quote } from "./quoteBits";

// Where the tasks of a quote's services go once it's paid.

type At = Pick<Quote, "project_to" | "project_id">;
const useProjects = (client: string, picked: string | null) => {
  const { sb } = useApp();
  return useLoad(async () => must(await sb.from("projects").select("id, name").or(`company_id.eq.${client}${picked ? `,id.eq.${picked}` : ""}`).is("archived_at", null).order("name")) as { id: string; name: string }[], `quote-projects:${client}:${picked}`).data ?? [];
};
const choices = (all: { id: string; name: string }[]) => [{ value: "none", label: "None" }, { value: "new", label: "New project" }, ...all.map((p) => ({ value: p.id, label: p.name }))];
const valueOf = (q: At) => (q.project_to === "old" ? (q.project_id ?? "none") : q.project_to);
const toAt = (v: string): At => (v === "none" || v === "new" ? { project_to: v, project_id: null } : { project_to: "old", project_id: v });

/** While the quote is written: one more of its terms. */
export function ProjectRow({ q, client, patch }: { q: At; client: string; patch: (p: At) => void }) {
  const all = useProjects(client, q.project_id);
  return <Property icon={<Folder />} label="Project"><Select className={quiet} ariaLabel="Project" value={valueOf(q)} onChange={(v) => patch(toAt(v))} options={choices(all)} /></Property>;
}

/** After it's signed: where the tasks went, or what stopped them. */
export function ProjectPart({ q, client, reload }: { q: Quote; client: string; reload: () => void }) {
  const { sb } = useApp();
  const all = useProjects(client, q.project_id);
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const now = to ?? valueOf(q);
  const added = q.tasks_at ? all.find((p) => p.id === q.project_id) : null;
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    // Not tried again after a lost answer: it says so itself when the tasks are already there.
    const at = toAt(now);
    const { error: e } = await sb.rpc("quote_tasks", { p_quote: q.id, p_to: at.project_to, p_project: at.project_id });
    setBusy(false);
    if (e) return setError(plainError(e.message, "Couldn't add the tasks"));
    notify(q.paid_at ? "Tasks added" : "Saved. The tasks are added once it's paid.");
    setTo(null);
    reload();
  }
  return (
    <Section icon={<Folder />} label="Project">
      {q.tasks_at ? (
        <div className="mt-1 space-y-2">
          <p className="text-[13px]">Tasks added{q.project_id ? <> to <Link href={`/projects/${q.project_id}`} className="font-medium hover:underline">{added?.name ?? "the project"}</Link></> : ""}.</p>
          {q.tasks_problem ? <ErrorNote message={`Without the tasks of ${q.tasks_problem}`} /> : null}
        </div>
      ) : (
        <div className="mt-1 space-y-2">
          <p className="text-[12px] text-muted">{q.paid_at ? "Adds the tasks of its services to a project." : "The tasks of its services are added once it's paid."}</p>
          <Select ariaLabel="Project" value={now} onChange={setTo} options={choices(all)} />
          {q.tasks_problem ? <ErrorNote message={`The tasks weren't added: ${q.tasks_problem}`} /> : null}
          {error ? <ErrorNote message={error} /> : null}
          {(q.paid_at ? now !== "none" : now !== valueOf(q)) ? <Button variant="ghost" busy={busy} onClick={() => void save()}>{q.paid_at ? "Add tasks" : "Save"}</Button> : null}
        </div>
      )}
    </Section>
  );
}
