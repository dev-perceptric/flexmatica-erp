"use client";

import { memo, useState } from "react";
import { fmtNum } from "@/lib/format";
import { laneOrder, type Spot } from "@/lib/boardOrder";
import { AddForm, useAdder, useDrops, type GroupProps } from "./BoardView";
import { ChevronRight, Plus } from "./Icons";
import { details, label, laneNames, laneTitle, type Lane } from "./lanes";
import type { Column } from "./ListTools";
import { hue, IconButton } from "./ui";
import { useMoves } from "./useMoves";

// One line per record: the name, then the view's shown fields. Grouped, each group folds, and a line is dragged to another one.

export function GroupedList<T extends { id: string }>({ columns, shown, rows, by, onOpen, onError, positionOf, onPlace, sorted = false, onContext, openId, onAdd, addLabel = "Name", noun = "record", empty = false, card, laneTotal }: GroupProps<T> & { by: Lane<T> | null }) {
  const [folded, setFolded] = useState<string[]>([]);
  const names = by ? laneNames(by, rows, empty) : [""];
  const within = !!onPlace && !!positionOf && !sorted;
  const at = new Map(names.map((n, i) => [n, i]));
  const cells: T[][] = names.map(() => []);
  if (by) for (const r of rows) for (const n of by.of(r)) cells[at.get(n) ?? 0]!.push(r);
  else cells[0] = rows;
  const placed = cells.map((c) => (within ? laneOrder(c, positionOf!) : c));
  const isShut = (i: number) => !!by && folded.includes(names[i]!);
  // A folded group is still somewhere to drop, but its lines aren't there to move to.
  const open = placed.map((c, i) => (isShut(i) ? [] : c));
  const cellName = (i: number) => (by ? laneTitle(by, names[i]!) : "the list");
  const go = useDrops({ positionOf, onPlace, onError });
  const first = columns.find((c) => c.first) ?? columns[0]!;
  const moves = useMoves<T>({
    cells: open, cols: 1, within, cellName, onOpen, onContext,
    nameOf: (r) => label(first.get(r)) || "Untitled",
    across: () => !!by?.move,
    onDrop: (r: T, from: Spot, to: Spot, others: T[]) => void go(r, by ? [{ lane: by, from: names[from.lane]!, to: names[to.lane]! }] : [], isShut(to.lane) ? placed[to.lane]!.filter((x) => x.id !== r.id) : others, within ? (isShut(to.lane) ? placed[to.lane]!.length : to.index) : null),
  });
  const adder = useAdder<T>({ cells: placed, groupsOf: (i) => (by ? [{ lane: by, name: names[i]! }] : []), onAdd, positionOf: within ? positionOf : undefined, onPlace, onError });
  const { adding } = adder;
  const canDrag = within || !!by?.move;
  const line = (r: T) => <Line<T> r={r} columns={columns} shown={shown} skip={by?.key} all={!!card && !card.few} />;
  const list = (i: number) => (
    <>
      <ul className="divide-y divide-line-light">
        {moves.items(i).map((it) =>
          "gap" in it ? <li key="gap" aria-hidden className="bg-signal-pale shadow-picked" style={{ height: it.gap }} /> : (
            <li key={it.key} className="[content-visibility:auto] [contain-intrinsic-size:auto_40px]">
              <button type="button" {...moves.card(it.row, it.key, it.at, it.lifted)} aria-current={openId === it.row.id || undefined} className={`flex min-h-10 w-full min-w-0 touch-manipulation flex-wrap items-center gap-x-4 gap-y-1 px-(--gutter) py-1.5 text-left select-none outline-none focus-visible:shadow-focus active:bg-pressed ${it.lifted ? "bg-panel shadow-pop" : openId === it.row.id ? "bg-signal-pale" : "hover:bg-hover"} ${canDrag ? "cursor-grab active:cursor-grabbing" : ""}`}>
                {line(it.row)}
              </button>
            </li>
          ),
        )}
      </ul>
      {adding?.cell === i ? <div className="px-(--gutter) py-1.5"><AddForm state={adding} label={by ? `New ${noun} in ${cellName(i)}` : `New ${noun}`} placeholder={addLabel} onType={adder.type} onStop={adder.stop} onAdd={() => void adder.add(i, adding.text, true)} /></div> : onAdd ? (
        <button type="button" onClick={() => adder.start(i, true)} aria-label={by ? `Add to ${cellName(i)}` : undefined} className="flex min-h-9 w-full items-center gap-2 px-(--gutter) text-left text-[13px] text-muted outline-none hover:bg-hover hover:text-ink focus-visible:shadow-focus"><Plus size={14} className="shrink-0" /> Add {noun}</button>
      ) : null}
    </>
  );
  if (!rows.length && !onAdd) return <p className="px-4 py-16 text-center text-[13px] text-muted">No matches</p>;
  return (
    <div className="bg-panel pb-6">
      {by ? names.map((name, i) => {
        const color = hue(by.tones?.[name] ?? "gray");
        const sum = laneTotal?.(placed[i]!);
        return (
          <section key={name || "none"} ref={moves.cell(i)} aria-label={cellName(i)} className={moves.over(i) ? "bg-signal-pale" : ""}>
            <header className="sticky top-0 z-[5] flex min-h-10 items-center gap-2 border-y border-line-light bg-canvas px-(--gutter)">
              <button type="button" aria-expanded={!isShut(i)} onClick={() => setFolded(isShut(i) ? folded.filter((f) => f !== name) : [...folded, name])} className="-ml-1 flex min-h-8 min-w-0 items-center gap-2 rounded-md px-1 text-left text-[13px] outline-none hover:bg-hover focus-visible:shadow-focus">
                <ChevronRight size={14} className={`shrink-0 text-faint transition-transform duration-[var(--duration-fast)] ${isShut(i) ? "" : "rotate-90"}`} />
                <span className="min-w-0 rounded-md px-2 py-0.5 font-medium wrap-anywhere text-inverted" style={{ backgroundColor: `var(--${color}-11)` }}>{cellName(i)}</span>
                <span className="text-[12px] text-muted tabular-nums">{fmtNum(placed[i]!.length)}</span>
                {sum !== null && sum !== undefined && sum !== "" ? <span className="text-[12px] text-muted tabular-nums">{sum}</span> : null}
              </button>
              {onAdd && !isShut(i) ? <IconButton label={`New ${noun} in ${cellName(i)}`} align="end" className="ml-auto size-7" onClick={() => adder.start(i, true)}><Plus size={14} /></IconButton> : null}
            </header>
            {isShut(i) ? null : list(i)}
          </section>
        );
      }) : <div ref={moves.cell(0)}>{list(0)}</div>}
      {moves.ghost((r) => <span className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">{line(r)}</span>)}
      {moves.say}
    </div>
  );
}

function Fields<T extends { id: string }>({ r, columns, shown, skip, all }: { r: T; columns: Column<T>[]; shown: Column<T>[]; skip?: string; all: boolean }) {
  const first = columns.find((c) => c.first) ?? columns[0]!;
  return (
    <>
      <span className={`wrap-anywhere text-[13px] ${all ? "min-w-48 flex-1" : "w-64 shrink-0 font-medium"}`}>{first.render(r)}</span>
      {details(columns, shown, skip, all).filter((c) => !all || !blankly(c.get(r))).map((c) => (
        <span key={c.key} title={all ? c.label : undefined} className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted">
          {all && c.brief ? null : <span className="shrink-0 text-faint">{c.icon}</span>}
          <span className="min-w-0 wrap-anywhere">{(all && c.brief ? c.brief : c.render)(r)}</span>
        </span>
      ))}
    </>
  );
}
const blankly = (v: unknown) => v === null || v === undefined || v === "";
const Line = memo(Fields) as typeof Fields;
