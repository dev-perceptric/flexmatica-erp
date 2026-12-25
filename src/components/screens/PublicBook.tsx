"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDb } from "../Db";
import { AlignLeft, ArrowLeft, Building, CalendarCheck, CalendarDays, Mail, Phone, Refresh, UserIcon } from "../Icons";
import { Button, Empty, ErrorNote, Field, Input, Loading, Notice, TextArea, useAddressTab, useLoad } from "../ui";
import type { OpenLink } from "@/lib/meetings";
import { withRetry } from "@/lib/retry";
import { clock, Facts, Frame, fullDay, Line, send, TimePicker } from "./bookBits";

const STEPS = ["time", "details"] as const;

/** A booking link's page: a time, then who they are. Booking opens the meeting's own page. */
export function PublicBook({ name }: { name: string }) {
  const sb = useDb();
  const open = useLoad(async () => {
    const { data, error } = await withRetry(() => sb.rpc("book_open", { p_slug: name }));
    if (error) throw new Error(error.message);
    return { link: data as OpenLink | null };
  }, `book:${name}`);
  if (!open.data)
    return (
      <main className="min-h-dvh bg-canvas p-6">
        {open.error ? <Empty title="Connection problem" action={<Button onClick={open.reload}><Refresh size={14} /> Try again</Button>} /> : <div className="mx-auto max-w-[680px]"><Loading /></div>}
      </main>
    );
  if (!open.data.link)
    return (
      <main className="min-h-dvh bg-panel">
        <Empty figure="padlock" title="Booking unavailable">
          Please check the address, or contact the sender for a new link.
        </Empty>
      </main>
    );
  return <Booking name={name} link={open.data.link} />;
}

function Booking({ name, link }: { name: string; link: OpenLink }) {
  const router = useRouter();
  const [tz] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [step, setStep] = useAddressTab(`/book/${name}`, STEPS, "time");
  const [start, setStart] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const [who, setWho] = useState({ name: "", email: "", company: "", phone: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const set = (k: keyof typeof who) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setWho({ ...who, [k]: e.target.value });
    setError("");
  };
  const details = step === "details" && start !== null;

  async function book(e: React.FormEvent) {
    e.preventDefault();
    if (busy || start === null) return;
    if (who.name.trim().length < 2) return setError("Full name required");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(who.email.trim())) return setError("Valid email address required");
    if (link.place === "phone" && who.phone.replace(/\D/g, "").length < 6) return setError("Phone number required");
    setBusy(true);
    setError("");
    try {
      const { token } = await send<{ token: string }>(`/api/book/${name}`, { ...who, start, timezone: tz });
      router.replace(`/book/m/${token}`);
    } catch (x) {
      const why = (x as Error).message;
      setBusy(false);
      if (!/no longer available/.test(why)) return setError(why);
      // Someone was faster. What they typed stays for the next time they pick.
      setStart(null);
      setVersion((v) => v + 1);
      setNote(why);
      setStep("time");
    }
  }

  return (
    <Frame agency={link.agency} logo={link.logo} wide={!details}>
      <h1 className="mt-5 text-[22px] leading-tight font-semibold wrap-anywhere">{link.title}</h1>
      {link.description.trim() && !details ? <p className="mt-2 max-w-[560px] whitespace-pre-wrap wrap-anywhere text-body">{link.description.trim()}</p> : null}
      {details ? (
        <>
          <ul className="mt-3 space-y-2 text-body">
            <Line icon={<CalendarDays />}>
              <span className="font-medium text-ink">{fullDay(start, tz)}</span>, {clock(start, tz)} to {clock(start + link.minutes * 60_000, tz)}
            </Line>
          </ul>
          <div className="mt-2">
            <Facts minutes={link.minutes} place={link.place} where={link.place_at} tz={tz} />
          </div>
          <form onSubmit={(e) => void book(e)} noValidate className="mt-6 space-y-4">
            {link.mine ? <Notice message="Client view. Booking is limited to clients." /> : null}
            <Field icon={<UserIcon />} label="Full name">
              <Input aria-label="Full name" autoComplete="name" autoFocus maxLength={200} value={who.name} onChange={set("name")} />
            </Field>
            <Field icon={<Mail />} label="Email address">
              <Input aria-label="Email address" type="email" autoComplete="email" maxLength={254} value={who.email} onChange={set("email")} />
            </Field>
            {link.place === "phone" ? (
              <Field icon={<Phone />} label="Phone number">
                <Input aria-label="Phone number" type="tel" autoComplete="tel" maxLength={40} value={who.phone} onChange={set("phone")} />
              </Field>
            ) : null}
            <Field icon={<Building />} label="Company (optional)">
              <Input aria-label="Company" autoComplete="organization" maxLength={200} value={who.company} onChange={set("company")} />
            </Field>
            <Field icon={<AlignLeft />} label="Notes (optional)">
              <TextArea aria-label="Notes" rows={3} maxLength={2000} value={who.note} onChange={set("note")} />
            </Field>
            {error ? <ErrorNote message={error} /> : null}
            <div className="flex flex-wrap justify-between gap-2 pt-1">
              <Button variant="ghost" onClick={() => setStep("time")}>
                <ArrowLeft size={14} /> Back
              </Button>
              <Button type="submit" busy={busy} disabled={link.mine}>
                <CalendarCheck size={14} /> Confirm meeting
              </Button>
            </div>
          </form>
        </>
      ) : (
        <>
          <div className="mt-3">
            <Facts minutes={link.minutes} place={link.place} where={link.place_at} tz={tz} />
          </div>
          <div className="mt-6 border-t border-line-light pt-6">
            {note ? <div className="mb-4"><ErrorNote message={note} /></div> : null}
            <TimePicker
              path={`/api/book/${name}`}
              tz={tz}
              version={version}
              onPick={(s) => {
                setStart(s);
                setNote("");
                setError("");
                setStep("details");
              }}
            />
          </div>
        </>
      )}
    </Frame>
  );
}
