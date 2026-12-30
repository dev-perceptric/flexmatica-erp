"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Calendar, CheckSquare, CircleDashed, Folder, Plus } from "../Icons";
import { Sheet } from "../Sheet";
import { Badge, Button, Empty, ErrorNote, Loading, must, useApp, useLoad } from "../ui";
import { projectStatusOf } from "@/lib/projects";
import { todayIn } from "@/lib/quotes";
import { loadProgress, NewProject, ProgressBar, PROJECT, ProjectIcon, type Project } from "./projectBits";
import { ClientRequests } from "./Requests";
import { blank } from "./shared";
import { Due } from "./taskBits";

/** A client's projects, as many as there are. */
export function ClientProjects({ client }: { client: { id: string; name: string } }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const list = useLoad(async () => {
    const [rows, progress] = await Promise.all([sb.from("projects").select(PROJECT).eq("company_id", client.id).order("archived_at", { nullsFirst: true }).order("created_at", { ascending: false }), loadProgress(sb, ws)]);
    return { rows: must(rows) as unknown as Project[], progress };
  }, `client-projects:${client.id}`);
  const button = <Button onClick={() => setAdding(true)}><Plus size={14} /> New project</Button>;
  return (
    <div className="space-y-4">
      {list.error ? <ErrorNote message={list.error} /> : !list.data ? <Loading /> : !list.data.rows.length ? (
        <Empty compact figure="format" title="No projects yet" action={button} />
      ) : (
        <>
          <div className="flex justify-end">{button}</div>
          <Sheet
            label="Projects"
            cols={[{ label: "Project", icon: <Folder /> }, { label: "Status", icon: <CircleDashed />, width: 110 }, { label: "Progress", icon: <CheckSquare />, width: 170 }, { label: "Due date", icon: <Calendar />, width: 130 }]}
            rows={list.data.rows.map((p) => ({
              key: p.id,
              open: () => router.push(`/projects/${p.id}`),
              cells: [
                <span key="n" className="flex items-center gap-2"><ProjectIcon project={p} /><span className="font-medium wrap-anywhere">{p.name}</span></span>,
                p.archived_at ? <Badge key="s">Archived</Badge> : <Badge key="s" tone={projectStatusOf(p.status).tone}>{projectStatusOf(p.status).label}</Badge>,
                <ProgressBar key="p" p={list.data!.progress.get(p.id)} />,
                p.due_on ? <Due key="d" due={p.due_on} closed={p.status === "done"} today={todayIn(ws.timezone)} /> : blank,
              ],
            }))}
          />
        </>
      )}
      <ClientRequests client={client.id} onOpen={(project) => router.push(`/projects/${project}/requests`)} />
      {adding ? <NewProject client={client} onClose={() => setAdding(false)} onMade={(id) => router.push(`/projects/${id}`)} /> : null}
    </div>
  );
}
