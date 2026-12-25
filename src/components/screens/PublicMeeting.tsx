"use client";

import Link from "next/link";
import { useState } from "react";
import { useDb, useMail } from "../Db";
import { ArrowLeft, Calendar, CalendarCheck, CalendarClock, CalendarDays, CalendarPlus, Clock, Download, Globe, Mail, Refresh, X } from "../Icons";
import { Modal } from "../Overlay";
import { Button, Empty, ErrorNote, Loading, Notice, useLoad } from "../ui";
import { googleLink } from "@/lib/ics";
import { calendarEvent, PLACE, type OpenMeeting } from "@/lib/meetings";
import { plainError, withRetry } from "@/lib/retry";
import { clock, Frame, fullDay, Line, PLACE_ICON, send, TimePicker, zoneName } from "./bookBits";

const LINK = "inline-flex min-h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium shadow-outline transition-[box-shadow,transform] duration-[var(--duration-fast)] hover:shadow-outline-hover active:scale-[0.97]";

/** A booked meeting's private page: the confirmation, the calendar buttons, and moving or cancelling it. */
export function PublicMeeting({ token }: { token: string }) {
  const sb = useDb();
  const emailed = useMail();
  const [tz] = useState(() => (typeof window === "undefined" ? "UTC" : Intl.DateTimeFormat().resolvedOptions().timeZone));
  const [moving, setMoving] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [moved, setMoved] = useState(false);
  const [version, setVersion] = useState(0);
  const open = useLoad(async () => {
    const { data, error: failed } = await withRetry(() => sb.rpc("meeting_open", { p_token: token }));
    if (failed) throw new Error(failed.message);
    return { m: data as OpenMeeting | null };
  }, `meeting:${token}`);
  if (!open.data)
    return (
      <main className="min-h-dvh bg-canvas p-6">
        {open.error ? <Empty title="Connection problem" action={<Button onClick={open.reload}><Refresh size={14} /> Try again</Button>} /> : <div className="mx-auto max-w-[560px]"><Loading /></div>}
      </main>
    );
  const m = open.data.m;
  if (!m)
    return (
      <main className="min-h-dvh bg-panel">
        <Empty figure="query" title="Meeting not found">
          Please check the address.
        </Empty>
      </main>
    );

  async function move() {
    if (busy || picked === null) return;
    setBusy(true);
    try {
      await send(`/api/book/m/${token}`, { start: picked });
      setMoving(false);
      setMoved(true);
      setError("");
    } catch (x) {
      setError((x as Error).message);
      setVersion((v) => v + 1);
    }
    setPicked(null);
    setBusy(false);
    open.reload();
  }
  async function cancel() {
    if (busy) return;
    setBusy(true);
    const { error: failed } = await withRetry(() => sb.rpc("book_cancel", { p_token: token }));
    setBusy(false);
    setAsking(false);
    setError(failed ? plainError(failed.message, "Cancellation failed. Please try again.") : "");
    open.reload();
  }

  const ahead = m.state === "booked";
  const title = { booked: "Meeting confirmed", now: "Meeting in progress", past: "Meeting complete", cancelled: "Meeting cancelled" }[m.state];
  const span = (from: string | number, to: string | number) => `${clock(from, tz)} to ${clock(to, tz)}`;
  const event = calendarEvent(m, token, `${window.location.origin}/book/m/${token}`);
  if (moving && ahead)
    return (
      <Frame agency={m.agency} logo={m.logo} wide>
        <h1 className="mt-5 text-[22px] leading-tight font-semibold wrap-anywhere">Reschedule {m.title}</h1>
        <ul className="mt-3 space-y-2 text-body">
          <Line icon={<CalendarDays />}>
            Current time: {fullDay(m.start, tz)}, {span(m.start, m.end)}
          </Line>
          <Line icon={<Globe />}>{zoneName(tz)}</Line>
        </ul>
        <div className="mt-6 space-y-4 border-t border-line-light pt-6">
          {error ? <ErrorNote message={error} /> : null}
          <TimePicker path={`/api/book/m/${token}`} tz={tz} version={version} onPick={(s) => { setError(""); setPicked(s); }} />
          <Button variant="ghost" onClick={() => { setMoving(false); setError(""); }}>
            <ArrowLeft size={14} /> Back
          </Button>
        </div>
        {picked !== null ? (
          <Modal
            title="New meeting time"
            onClose={() => setPicked(null)}
            submit
            footer={
              <>
                <Button variant="ghost" onClick={() => setPicked(null)}>
                  Back
                </Button>
                <Button busy={busy} onClick={() => void move()}>
                  <CalendarCheck size={14} /> Confirm
                </Button>
              </>
            }
          >
            <p>
              <span className="font-medium">{fullDay(picked, tz)}</span>, {span(picked, picked + m.minutes * 60_000)}
            </p>
          </Modal>
        ) : null}
      </Frame>
    );
  return (
    <Frame agency={m.agency} logo={m.logo}>
      <div className="mt-6 flex items-center gap-3">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${ahead || m.state === "now" ? "bg-success-soft text-success" : m.state === "cancelled" ? "bg-danger-soft text-danger" : "bg-hover text-muted"}`}>
          {m.state === "cancelled" ? <X size={20} /> : <CalendarCheck size={20} />}
        </span>
        <h1 className="min-w-0 text-[22px] leading-tight font-semibold wrap-anywhere">{title}</h1>
      </div>
      {moved && ahead ? <div className="mt-4"><Notice message={emailed ? "New time confirmed. The updated calendar event follows by email." : "New time confirmed. Please replace the event in your calendar."} /></div> : null}
      <p className="mt-5 text-[15px] font-medium wrap-anywhere">{m.title}</p>
      <ul className={`mt-3 space-y-2 text-body ${m.state === "cancelled" ? "line-through decoration-faint" : ""}`}>
        <Line icon={<CalendarDays />}>{fullDay(m.start, tz)}</Line>
        <Line icon={<Clock />}>
          {span(m.start, m.end)}, {zoneName(tz)}
        </Line>
        {m.state === "cancelled" ? null : (
          <Line icon={PLACE_ICON[m.place]}>
            {m.place === "video" ? (
              <a href={m.place_at} target="_blank" rel="noreferrer" className="font-medium text-signal-ink underline underline-offset-2">
                {m.place_at}
              </a>
            ) : m.place === "address" ? (
              m.place_at
            ) : (
              `${PLACE.phone} to ${m.phone}`
            )}
          </Line>
        )}
        {emailed && ahead ? <Line icon={<Mail />}>Confirmation sent by email</Line> : null}
      </ul>
      {error ? <div className="mt-4"><ErrorNote message={error} /></div> : null}
      {ahead ? (
        <>
          <section aria-label="Calendar" className="mt-6 border-t border-line-light pt-5">
            <h2 className="flex items-center gap-1.5 font-medium [&_svg]:size-4 [&_svg]:text-faint">
              <CalendarPlus /> Add to calendar
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <a className={LINK} href={googleLink(event)} target="_blank" rel="noreferrer">
                <Calendar size={14} /> Google Calendar
              </a>
              <a className={LINK} href={`/book/m/${token}/calendar`}>
                <Download size={14} /> Apple or Outlook
              </a>
            </div>
          </section>
          <section aria-label="Changes" className="mt-6 border-t border-line-light pt-5">
            <h2 className="flex items-center gap-1.5 font-medium [&_svg]:size-4 [&_svg]:text-faint">
              <CalendarClock /> Changes
            </h2>
            <p className="mt-1 text-muted">Available on this page until the meeting starts. The calendar event includes the link.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {m.movable ? (
                <Button variant="ghost" onClick={() => { setMoving(true); setMoved(false); }}>
                  <CalendarClock size={14} /> Reschedule
                </Button>
              ) : null}
              <Button variant="ghost" onClick={() => setAsking(true)}>
                <X size={14} /> Cancel meeting
              </Button>
            </div>
          </section>
        </>
      ) : m.slug && m.state !== "now" ? (
        <Link href={`/book/${m.slug}`} className={`${LINK} mt-6`}>
          <CalendarPlus size={14} /> New booking
        </Link>
      ) : null}
      {asking ? (
        <Modal
          title="Meeting cancellation"
          onClose={() => setAsking(false)}
          submit
          footer={
            <>
              <Button variant="ghost" onClick={() => setAsking(false)}>
                Keep meeting
              </Button>
              <Button variant="danger" busy={busy} onClick={() => void cancel()}>
                <X size={14} /> Cancel meeting
              </Button>
            </>
          }
        >
          <p>
            {m.title}, {fullDay(m.start, tz)} at {clock(m.start, tz)}
          </p>
        </Modal>
      ) : null}
    </Frame>
  );
}
