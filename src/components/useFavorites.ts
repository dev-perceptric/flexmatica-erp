"use client";

import { useEffect } from "react";
import { withRetry } from "@/lib/retry";
import { must, useApp, useLoad } from "./ui";
import type { Tone } from "@/lib/projects";

// Projects, views and pages someone keeps at hand, in the sidebar. Everyone has their own.

export type Favorite = { id: string; position: number; project_id: string | null; view_id: string | null; page_id: string | null; team_id: string | null; teams: { id: string; name: string; color: Tone } | null; pages: { id: string; title: string } | null; projects: { id: string; name: string; private: boolean; color: Tone; archived_at: string | null } | null; views: { id: string; name: string; object: string; project_id: string | null; team_id: string | null; config: { layout?: string } } | null };
type Kind = "project" | "view" | "page" | "team";
const CHANGED = "app:favorites";

export function useFavorites() {
  const { sb, ws, session } = useApp();
  const key = `${ws.id}:favorites`;
  const list = useLoad(async () => must(await sb.from("favorites").select("id, position, project_id, view_id, page_id, team_id, pages(id, title), teams(id, name, color), projects(id, name, private, color, archived_at), views(id, name, object, project_id, team_id, config)").eq("workspace_id", ws.id).eq("user_id", session.user.id).order("position").order("id")) as unknown as Favorite[], key, `scr:${key}`);
  const { reload } = list;
  useEffect(() => {
    window.addEventListener(CHANGED, reload);
    return () => window.removeEventListener(CHANGED, reload);
  }, [reload]);
  // What was deleted, or can't be opened any more, isn't in the list.
  const rows = (list.data ?? []).filter((f) => f.projects || f.views || f.pages || (f.teams && ws.above?.includes("teams")));
  const find = (kind: Kind, id: string) => rows.find((f) => f[`${kind}_id`] === id);
  const said = () => window.dispatchEvent(new Event(CHANGED));
  return {
    rows,
    has: (kind: Kind, id: string) => !!find(kind, id),
    toggle: async (kind: Kind, id: string) => {
      const was = find(kind, id);
      const { error } = await withRetry(() => (was ? sb.from("favorites").delete().eq("id", was.id) : sb.from("favorites").insert({ workspace_id: ws.id, [`${kind}_id`]: id, position: (rows.at(-1)?.position ?? 0) + 1024 })));
      said();
      if (error && !/duplicate key/.test(error.message)) throw new Error(error.message);
      return !was;
    },
    place: async (saves: { id: string; position: number }[]) => {
      list.set((all) => all?.map((f) => ({ ...f, position: saves.find((s) => s.id === f.id)?.position ?? f.position })).sort((a, b) => a.position - b.position) ?? all);
      for (const x of saves) {
        const { error } = await withRetry(() => sb.from("favorites").update({ position: x.position }).eq("id", x.id));
        if (error) { said(); throw new Error(error.message); }
      }
    },
  };
}
