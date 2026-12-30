"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useDb, useSession } from "../Db";
import { ArrowLeft, ChevronRight, Folder, LogOut } from "../Icons";
import { Mark } from "../Mark";
import { Button, Empty, ErrorNote, IconButton, Loading, useLoad } from "../ui";
import type { ClientPage } from "@/lib/clients";
import { withRetry } from "@/lib/retry";
import { ClientProject, poster } from "./PublicProject";

type Row = { id: string; name: string; agency: string };

/** What a guest sees: the projects shared with them, and one of them. They aren't on anybody's team, so there's no more to it. */
export function SharedProjects({ id }: { id?: string }) {
  const sb = useDb();
  const router = useRouter();
  const session = useSession();
  const me = session?.user.id;
  const [team, setTeam] = useState(false);
  useEffect(() => {
    if (session === null) router.replace(`/login?next=${encodeURIComponent(id ? `/shared/${id}` : "/shared")}`);
  }, [session, router, id]);
  const list = useLoad(async () => {
    if (!me) return null;
    const [mine, own] = await Promise.all([withRetry(() => sb.rpc("guest_projects")), sb.from("workspace_members").select("workspace_id").eq("user_id", me).limit(1)]);
    if (mine.error) throw new Error(mine.error.message);
    setTeam(!!own.data?.length);
    return mine.data as Row[];
  }, `shared:${me}`);
  // With one project there's nothing to pick.
  const at = id ?? (list.data?.length === 1 ? list.data[0]!.id : undefined);
  const one = useLoad(async () => {
    if (!me || !at) return null;
    const { data, error } = await withRetry(() => sb.rpc("guest_open", { p_project: at }));
    if (error) throw new Error(error.message);
    return { at, page: data as ClientPage | null };
  }, `shared:${me}:${at}`);
  if (!session) return null;
  const error = list.error || one.error;
  const page = one.data?.at === at ? one.data?.page : undefined;
  return (
    <main className="h-dvh overflow-y-auto overscroll-contain bg-canvas">
      <div className="mx-auto w-full max-w-[720px] space-y-4 px-3 py-4 sm:px-6 sm:py-8">
        <header className="flex min-h-9 items-center gap-2 text-[13px]">
          <Mark />
          {id && (list.data?.length ?? 0) > 1 ? <Link href="/shared" className="flex items-center gap-1 text-muted hover:text-ink"><ArrowLeft size={14} /> All projects</Link> : null}
          <span className="min-w-0 flex-1 text-right text-muted wrap-anywhere">{session.user.email}</span>
          {team ? <Button variant="ghost" onClick={() => router.push("/")}>Your workspace</Button> : list.data ? <Button variant="ghost" onClick={() => router.push("/?start")}>Create a workspace</Button> : null}
          <IconButton label="Sign out" onClick={() => void sb.auth.signOut()}><LogOut size={14} /></IconButton>
        </header>
        {error ? <ErrorNote message={error} /> : null}
        {at ? (
          page ? <ClientProject key={at} p={page} post={poster(at, async () => (await sb.auth.getSession()).data.session?.access_token)} reload={one.reload} /> : one.data?.at === at ? <Empty figure="padlock" title="This project isn't shared with you">Please ask the agency to invite {session.user.email}.</Empty> : error ? null : <Loading />
        ) : !list.data ? (error ? null : <Loading />) : list.data.length ? (
          <ul className="divide-y divide-line-light rounded-2xl bg-panel px-5 py-2 shadow-card">
            {list.data.map((p) => (
              <li key={p.id}>
                <Link href={`/shared/${p.id}`} className="flex items-center gap-3 py-3 text-[14px] hover:underline"><Folder size={16} className="shrink-0 text-muted" /><span className="min-w-0 flex-1 wrap-anywhere"><span className="block font-medium">{p.name}</span><span className="block text-[13px] text-muted">{p.agency}</span></span><ChevronRight size={14} className="text-faint" /></Link>
              </li>
            ))}
          </ul>
        ) : <Empty figure="format" title="No shared projects">Projects show up here once an agency invites you.</Empty>}
      </div>
    </main>
  );
}
