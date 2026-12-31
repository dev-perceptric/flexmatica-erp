"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { placeCard } from "@/lib/boardOrder";
import { viewPath } from "@/lib/viewPaths";
import { pageTitle } from "@/lib/pages";
import { PageText } from "./Icons";
import { useFavorites, type Favorite } from "./useFavorites";
import { LAYOUTS, listError, requestView } from "./ListTools";
import { ProjectIcon, TeamIcon } from "./screens/projectBits";
import { wasDrag } from "./pointer";
import { useMoves } from "./useMoves";

const nameOf = (f: Favorite) => f.projects?.name ?? (f.pages ? pageTitle(f.pages) : f.teams ? f.teams.name : f.views!.name);
const pathOf = (f: Favorite) => (f.projects ? `/projects/${f.projects.id}` : f.pages ? `/wiki/${f.pages.id}` : f.teams ? `/projects/teams/${f.teams.id}` : viewPath(f.views!.object, f.views!.project_id ?? f.views!.team_id, f.views!.id));

// A list puts its open view in the address by itself, which the router doesn't hear of.
const viewNow = () => new URLSearchParams(window.location.search).get("view");
const onAddress = (f: () => void) => { const on = ["app:address", "popstate"]; on.forEach((e) => window.addEventListener(e, f)); return () => on.forEach((e) => window.removeEventListener(e, f)); };

/** Projects, views and pages someone keeps at hand. The section is there once there's one, and dragging sets the order. */
export function Favorites({ onGo }: { onGo?: () => void }) {
  const fav = useFavorites();
  const router = useRouter();
  const path = usePathname();
  const view = useSyncExternalStore(onAddress, viewNow, () => null);
  const moves = useMoves<Favorite>({
    cells: [fav.rows], cols: 1, within: fav.rows.length > 1, across: () => false, nameOf, cellName: () => "Favorites", onOpen: () => {},
    onDrop: (f, _from, to, others) => void fav.place(placeCard(others, f.id, to.index)).catch((e) => listError(String(e.message))),
  });
  if (!fav.rows.length) return null;
  const open = (f: Favorite) => { if (f.views) requestView(f.views.object, f.views.id); onGo?.(); };
  return (
    <div role="group" aria-label="Favorites" className="contents">
      <p className="label-mono mt-2 flex min-h-6 items-center px-2.5">Favorites</p>
      <ul ref={moves.cell(0)} className="flex flex-col gap-0.5">
        {moves.items(0).map((it) => {
          if ("gap" in it) return <li key="gap" aria-hidden className="h-8 rounded-md bg-signal-pale" />;
          const f = it.row;
          const { ref, onKeyDown, ...card } = moves.card(f, it.key, it.at, it.lifted);
          const on = f.projects ? path === pathOf(f) && !fav.rows.some((x) => x.view_id && x.view_id === view) : f.pages || f.teams ? path === pathOf(f) : view === f.view_id;
          return (
            <li key={it.key}>
              <Link
                {...card}
                ref={ref as React.Ref<HTMLAnchorElement>}
                tabIndex={0}
                href={pathOf(f)}
                draggable={false}
                aria-current={on ? "page" : undefined}
                onKeyDown={(e) => { if (e.key === "Enter" && !it.lifted) { e.preventDefault(); router.push(pathOf(f)); open(f); } else onKeyDown(e); }}
                onClick={(e) => { if (wasDrag()) return e.preventDefault(); open(f); }}
                className={`relative flex min-h-8 items-center gap-2 rounded-md px-2.5 py-1 text-[13px] outline-none select-none hover:bg-hover focus-visible:shadow-focus ${it.lifted ? "bg-panel shadow-pop" : on ? "bg-pressed font-medium text-ink before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-signal" : "text-nav"}`}
              >
                {f.projects ? <ProjectIcon project={f.projects} size={16} /> : f.pages ? <PageText size={16} /> : f.teams ? <TeamIcon team={f.teams} size={16} /> : <span className="flex size-4 shrink-0 items-center justify-center">{(LAYOUTS.find((l) => l.value === f.views!.config.layout) ?? LAYOUTS[0]!).icon}</span>}
                <span className="min-w-0 wrap-anywhere">{nameOf(f)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {moves.ghost((f) => <span className="block px-2.5 py-1.5 text-[13px]">{nameOf(f)}</span>)}
      {moves.say}
    </div>
  );
}
