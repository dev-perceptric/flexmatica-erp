"use client";

import { useMemo, useState } from "react";
import { AgencyMark } from "../QuotePaper";
import { ChevronRight, Clock, Globe, MapPin, Phone, Refresh, Video } from "../Icons";
import { Button, Empty, ErrorNote, Loading, useLoad } from "../ui";
import { hour12Of } from "@/lib/format";
import { PLACE, type Place } from "@/lib/meetings";
import { addDays, weekdayOf, zoned } from "@/lib/slots";

// What the two public meeting pages share: the frame, the meeting's facts, and the calendar with its open times.

export const PLACE_ICON: Record<Place, React.ReactNode> = { phone: <Phone />, video: <Video />, address: <MapPin /> };
const show = (at: string | number, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o }).format(new Date(at));
/** "2:30 PM", or "14:30" where the visitor's own computer writes it that way. */
export const clock = (at: string | number, tz: string) => show(at, tz, { hour: "numeric", minute: "2-digit", hour12: hour12Of(navigator.language) });
export const fullDay = (at: string | number, tz: string) => show(at, tz, { weekday: "long", month: "long", day: "numeric" });
export const zoneName = (tz: string) => tz.replaceAll("_", " ");

/** Asks our server. The database's own sentences come back as the error. */
export async function send<T>(path: string, body: object): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as (T & { error?: string }) | null;
  if (res?.ok && data) return data;
  throw new Error(data?.error ?? "Connection problem. Please try again.");
}

export function Frame({ agency, logo, wide = false, children }: { agency: string; logo: string | null; wide?: boolean; children: React.ReactNode }) {
  return (
    <main className="h-dvh overflow-y-auto overscroll-contain bg-canvas">
      <div className={`mx-auto w-full px-3 py-4 transition-[max-width] duration-[var(--duration-normal)] ease-[var(--ease-out)] sm:px-6 sm:py-10 ${wide ? "max-w-[860px]" : "max-w-[560px]"}`}>
        <div className="brand-edge overflow-hidden rounded-xl bg-panel px-5 py-6 shadow-card sm:px-8 sm:py-8">
          <AgencyMark name={agency} logo={logo} />
          {children}
        </div>
      </div>
    </main>
  );
}

/** One line of the meeting's facts: an icon and the words. */
export const Line = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => (
  <li className="flex items-start gap-2 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-faint">
    {icon} <span className="min-w-0 wrap-anywhere">{children}</span>
  </li>
);

export function Facts({ minutes, place, where, tz }: { minutes: number; place: Place; where?: string; tz: string }) {
  return (
    <ul className="space-y-2 text-body">
      <Line icon={<Clock />}>{minutes} minutes</Line>
      <Line icon={PLACE_ICON[place]}>{place === "address" && where ? where : PLACE[place]}</Line>
      <Line icon={<Globe />}>{zoneName(tz)}</Line>
    </ul>
  );
}

const monthOf = (day: string) => day.slice(0, 7);
const ICON_ROUND = "flex size-9 items-center justify-center rounded-full text-muted transition-colors duration-[var(--duration-fast)] enabled:hover:bg-hover enabled:hover:text-ink disabled:opacity-30";

/** A month with its open days, and the picked day's times beside it, all in the visitor's time zone. */
export function TimePicker({ path, tz, version, onPick }: { path: string; tz: string; version: number; onPick: (start: number) => void }) {
  const open = useLoad(() => send<{ slots: number[] }>(path, {}), `slots:${path}:${version}`);
  const days = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const s of open.data?.slots ?? []) {
      const d = zoned(s, tz).date;
      map.set(d, [...(map.get(d) ?? []), s]);
    }
    return map;
  }, [open.data, tz]);
  const all = [...days.keys()];
  const [picked, setPicked] = useState("");
  const [turned, setTurned] = useState("");
  if (!open.data)
    return open.error ? (
      <div className="space-y-3">
        <ErrorNote message={open.error} />
        <Button variant="ghost" onClick={open.reload}>
          <Refresh size={14} /> Try again
        </Button>
      </div>
    ) : (
      <Loading />
    );
  if (!all.length) return <Empty compact figure="dish" title="No open times" />;
  const [first, last] = [monthOf(all[0]!), monthOf(all.at(-1)!)];
  const month = turned && turned >= first && turned <= last ? turned : first;
  const inMonth = all.filter((d) => monthOf(d) === month);
  const day = days.has(picked) && monthOf(picked) === month ? picked : inMonth[0];
  const turn = (n: number) => setTurned(monthOf(addDays(`${month}-15`, n * 30)));
  const start = `${month}-01`;
  const count = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const at = (d: string) => `${d}T12:00:00Z`;
  return (
    <div className="grid gap-x-8 gap-y-6 md:grid-cols-[minmax(0,1fr)_180px]">
      <div className="min-w-0">
        <div className="flex items-center justify-between">
          <h2 aria-live="polite" className="text-[15px] font-semibold">{show(at(start), "UTC", { month: "long", year: "numeric" })}</h2>
          <span className="flex">
            <button type="button" aria-label="Previous month" className={ICON_ROUND} disabled={month <= first} onClick={() => turn(-1)}>
              <ChevronRight size={18} className="rotate-180" />
            </button>
            <button type="button" aria-label="Next month" className={ICON_ROUND} disabled={month >= last} onClick={() => turn(1)}>
              <ChevronRight size={18} />
            </button>
          </span>
        </div>
        <div role="group" aria-label="Days" className="mt-2 grid grid-cols-7 gap-1">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} aria-hidden className="flex h-8 items-center justify-center text-[12px] text-faint">
              {show(at(`2026-02-0${i + 1}`), "UTC", { weekday: "short" }).slice(0, 2)}
            </span>
          ))}
          {Array.from({ length: weekdayOf(start) }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {Array.from({ length: count }, (_, i) => {
            const d = addDays(start, i);
            const free = days.has(d);
            const on = d === day;
            return (
              <button
                key={d}
                type="button"
                disabled={!free}
                aria-pressed={on}
                aria-label={fullDay(at(d), "UTC")}
                onClick={() => setPicked(d)}
                className={`mx-auto flex aspect-square w-full max-w-11 items-center justify-center rounded-full text-[14px] tabular-nums transition-[background-color,color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] enabled:active:scale-95 ${on ? "bg-signal font-semibold text-white" : free ? "bg-signal-soft font-semibold text-signal-ink hover:brightness-95" : "text-light"}`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>
      {day ? (
        <section aria-label="Times" className="min-w-0">
          <h2 className="flex min-h-9 items-center text-[13px] font-medium">{show(at(day), "UTC", { weekday: "long", month: "short", day: "numeric" })}</h2>
          <div key={day} className="rise -mx-1 mt-2 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2 px-1 py-1 md:max-h-[336px] md:grid-cols-1 md:overflow-y-auto">
            {days.get(day)!.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onPick(s)}
                className="min-h-10 rounded-md bg-panel px-3 text-[14px] font-medium tabular-nums shadow-outline transition-[background-color,box-shadow,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] hover:bg-signal-soft hover:text-signal-ink hover:shadow-outline-hover active:scale-[0.97]"
              >
                {clock(s, tz)}
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
