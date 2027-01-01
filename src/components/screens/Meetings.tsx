"use client";

import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import { useMail } from "../Db";
import { askConfirm, tell } from "../Dialogs";
import { useTeamChoices } from "../FieldColumns";
import { AlignLeft, Ban, Calendar, CalendarCheck, CalendarClock, CalendarDays, Check, Clock, Copy, ExternalLink, Globe, Hash, History, Hourglass, LinkIcon, MapPin, MoreHorizontal, Pencil, Phone, Plus, Sliders, Tag, Trash, Undo, User, Users, Video, X } from "../Icons";
import { Modal } from "../Overlay";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Sheet } from "../Sheet";
import { Badge, Button, DateTile, Empty, ErrorNote, Field, HeaderAction, IconButton, Input, Loading, must, Page, Property, quiet, Section, Segmented, Switch, TabNav, TextArea, useAddressTab, useApp, useLoad } from "../ui";
import { firstDayOfWeek, fmtDate, fmtParts, fmtTime } from "@/lib/format";
import { PLACE, slugFrom, slugOk, type Place } from "@/lib/meetings";
import { withRetry } from "@/lib/retry";
import { daysFrom, weekProblem, zoned, type Stretch } from "@/lib/slots";
import { notify } from "../Undo";
import { PLACE_ICON } from "./bookBits";
import { at as when, ChangeMeeting, fineFor, formsWith, NO_CALENDAR } from "./meetingBits";
import { attempt, copyLink } from "./quoteBits";
import { day } from "./shared";

type Meeting = {
  id: string;
  host_id: string | null;
  company_id: string | null;
  title: string;
  place: Place;
  place_at: string;
  name: string;
  phone: string | null;
  note: string;
  start_at: string;
  end_at: string;
  status: "booked" | "cancelled";
  no_show: boolean;
  token: string;
  companies: { name: string } | null;
};
type Type = { id: string; slug: string; name: string; description: string; minutes: number; place: Place; place_at: string; active: boolean };
type Hours = { timezone: string; week: Stretch[][]; off: string[]; gap: number; notice: number; ahead: number; per_day: number | null; saved_at: string | null };

const MEETING = "id, host_id, company_id, title, place, place_at, name, phone, note, start_at, end_at, status, no_show, token, companies(name)";
/** Someone whose role only looks has no hours yet. */
const NONE: Hours = { timezone: "UTC", week: [[], [], [], [], [], [], []], off: [], gap: 0, notice: 0, ahead: 60, per_day: null, saved_at: null };
const HOURS = "timezone, week, off, gap, notice, ahead, per_day, saved_at";
const TABS = ["upcoming", "types", "availability"] as const;
export const bookLink = (slug: string) => `${window.location.origin}/book/${slug}`;
export const meetingLink = (token: string) => `${window.location.origin}/book/m/${token}`;

/** What's booked, the links that book it, and the hours behind them. Types and hours are each person's own. */
export function MeetingsScreen({ asked }: { asked?: string }) {
  const { sb, ws, session } = useApp();
  const [tab, setTab] = useAddressTab("/meetings", TABS, "upcoming", asked);
  const me = session.user.id;
  const mine = useLoad(
    async () => {
      // The first visit makes office hours and an "Intro call", so there's a link to share at once.
      must(await sb.rpc("meetings_setup", { p_ws: ws.id }).then((r) => ({ ...r, data: true })));
      const [types, hours] = await Promise.all([
        sb.from("meeting_types").select("id, slug, name, description, minutes, place, place_at, active").eq("workspace_id", ws.id).eq("owner_id", me).order("created_at"),
        sb.from("hours").select(HOURS).eq("workspace_id", ws.id).eq("user_id", me).maybeSingle(),
      ]);
      return { types: must(types) as Type[], hours: must({ ...hours, data: hours.data ?? { ...NONE, timezone: ws.timezone } }) as Hours };
    },
    `meetings-mine:${ws.id}`,
    `scr:${ws.id}:meetings-mine`,
  );
  const share = mine.data?.types.find((t) => t.active);
  // Owners and admins look after the rest of the team's links and hours too, for when someone is ill.
  const leads = ws.role !== "member";
  const team = useTeamChoices(sb, ws.id);
  const [whose, setWhose] = useState(me);
  return (
    <Page
      icon={<CalendarDays size={14} />}
      title="Meetings"
      tabs={
        <TabNav
          look="line"
          label="Meetings"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "upcoming", label: "Meetings", icon: <Calendar size={14} /> },
            { value: "types", label: "Meeting types", icon: <LinkIcon size={14} /> },
            { value: "availability", label: "Availability", icon: <Clock size={14} /> },
          ]}
        />
      }
      actions={
        share ? (
          <Button variant={tab === "upcoming" ? "primary" : "ghost"} onClick={() => void copyLink(bookLink(share.slug), "Booking link copied")}>
            <LinkIcon size={14} /> Copy booking link
          </Button>
        ) : null
      }
    >
      <div className={tab === "availability" ? "max-w-[760px]" : ""}>
        {tab === "upcoming" ? (
          <List share={share} />
        ) : mine.data ? (
          tab === "types" ? (
            <div className="space-y-10">
              <Types types={mine.data.types} reload={mine.reload} />
              {leads && team.length > 1 ? <TeamTypes team={team} me={me} /> : null}
            </div>
          ) : (
            <div className="space-y-8">
              {leads && team.length > 1 ? <Property icon={<User />} label="Team member"><Select className={quiet} ariaLabel="Team member" value={whose} onChange={setWhose} options={team} /></Property> : null}
              {whose === me ? <Availability key={JSON.stringify(mine.data.hours)} saved={mine.data.hours} who={me} reload={mine.reload} /> : <TheirHours key={whose} who={whose} />}
            </div>
          )
        ) : mine.error ? (
          <ErrorNote message={mine.error} />
        ) : (
          <Loading />
        )}
      </div>
    </Page>
  );
}

/** A teammate's hours, for an owner or admin. */
function TheirHours({ who }: { who: string }) {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => ({ hours: must({ ...(await sb.from("hours").select(HOURS).eq("workspace_id", ws.id).eq("user_id", who).maybeSingle()) }) as Hours | null }), `meetings-of:${ws.id}:${who}`);
  if (rec.error) return <ErrorNote message={rec.error} />;
  if (!rec.data) return <Loading />;
  if (!rec.data.hours) return <Empty compact figure="dish" title="No availability yet">They have not opened Meetings yet, so nobody can book with them.</Empty>;
  return <Availability key={JSON.stringify(rec.data.hours)} saved={rec.data.hours} who={who} reload={rec.reload} />;
}

// Meetings ----------------------------------------------------------------------------------------------------------------

function List({ share }: { share?: Type }) {
  const { sb, ws } = useApp();
  const team = useTeamChoices(sb, ws.id);
  const [when, setWhen] = useState<"upcoming" | "past">("upcoming");
  const rec = useLoad(
    async () => {
      const now = new Date().toISOString();
      const q = sb.from("meetings").select(MEETING).eq("workspace_id", ws.id).limit(200);
      return must(await (when === "upcoming" ? q.eq("status", "booked").gt("end_at", now).order("start_at") : q.or(`end_at.lte.${now},status.eq.cancelled`).order("start_at", { ascending: false }))) as unknown as Meeting[];
    },
    `meetings:${ws.id}:${when}`,
    `scr:${ws.id}:meetings:${when}`,
  );
  const rows = rec.data ?? [];
  const days = [...new Set(rows.map((m) => new Date(m.start_at).toDateString()))];
  return (
    <div className="space-y-6">
      <Segmented value={when} onChange={setWhen} options={[{ value: "upcoming", label: "Upcoming", icon: <CalendarClock size={13} /> }, { value: "past", label: "Past", icon: <History size={13} /> }]} />
      {rec.error ? <ErrorNote message={rec.error} /> : null}
      {!rec.data && !rec.error ? <Loading /> : null}
      {rec.data && !rows.length ? (
        when === "past" ? (
          <Empty figure="dish" title="No past meetings" />
        ) : (
          <Empty
            figure="dish"
            title="No upcoming meetings"
            action={
              share ? (
                <Button variant="ghost" onClick={() => void copyLink(bookLink(share.slug), "Booking link copied")}>
                  <LinkIcon size={14} /> Copy booking link
                </Button>
              ) : null
            }
          >
            Bookings from your link appear here and in Clients.
          </Empty>
        )
      ) : null}
      {days.map((d) => (
        <section key={d} aria-label={d} className="grid grid-cols-[40px_minmax(0,1fr)] items-start gap-x-4">
          <DateTile at={d} past={when === "past"} />
          <div className="min-w-0">
            <h2 className="flex min-h-9 items-center font-medium">{relative(d)}</h2>
            <ul className="divide-y divide-line-light">
              {rows
                .filter((m) => new Date(m.start_at).toDateString() === d)
                .map((m) => (
                  <Row key={m.id} m={m} host={team.length > 1 ? (team.find((t) => t.value === m.host_id)?.label ?? "Former member") : null} reload={rec.reload} />
                ))}
            </ul>
          </div>
        </section>
      ))}
    </div>
  );
}

function relative(d: string) {
  const days = Math.round((new Date(d).getTime() - new Date(new Date().toDateString()).getTime()) / 864e5);
  return `${days === 0 ? "Today, " : days === 1 ? "Tomorrow, " : ""}${fmtDate(d, { weekday: "long", month: "long" })}`;
}

function Row({ m, host, reload }: { m: Meeting; host: string | null; reload: () => void }) {
  const { sb, ws, session } = useApp();
  const canMail = useMail();
  // Read once per draw of the list, which is as exact as the list itself.
  const [now] = useState(() => Date.now());
  const off = m.status === "cancelled";
  const started = Date.parse(m.start_at) <= now;
  const over = Date.parse(m.end_at) <= now;
  const [changing, setChanging] = useState(false);
  async function cancel() {
    if (!(await askConfirm(`Cancel ${m.title} with ${m.name}?`, { body: canMail ? "A cancellation email will be sent." : "Emails are not available, so please contact them directly.", ok: "Cancel meeting", danger: true }))) return;
    if (await attempt(() => sb.rpc("meeting_cancel", { p_id: m.id }), "Couldn't cancel it")) reload();
  }
  const noShow = async () => {
    if (await attempt(() => sb.rpc("meeting_no_show", { p_id: m.id, p_on: !m.no_show }))) reload();
  };
  const may = m.host_id === session.user.id || ws.role !== "member";
  const items = [
    ...(!started && !off ? [{ label: "Copy reschedule link", icon: <LinkIcon size={14} />, onClick: () => void copyLink(meetingLink(m.token)) }] : []),
    ...(!started && !off && may ? [{ label: "Change host or location", icon: <Pencil size={14} />, onClick: () => setChanging(true) }] : []),
    ...(!started && !off && may ? [{ label: "Cancel meeting", icon: <X size={14} />, danger: true, onClick: () => void cancel() }] : []),
    ...(started && !off ? [{ label: m.no_show ? "Undo no-show" : "No-show", icon: m.no_show ? <Undo size={14} /> : <Ban size={14} />, onClick: () => void noShow() }] : []),
  ];
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1 py-2.5">
      <span className={`w-36 pt-1 tabular-nums ${off ? "text-faint line-through" : ""}`}>
        {fmtTime(m.start_at)} to {fmtTime(m.end_at)}
      </span>
      <div className="min-w-0 flex-1 basis-52 pt-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 font-medium wrap-anywhere">{m.name}</span>
          {m.companies && m.companies.name !== m.name ? (
            <Link href={`/clients/${m.company_id}`} className="min-w-0 wrap-anywhere text-muted hover:text-ink hover:underline">
              {m.companies.name}
            </Link>
          ) : null}
          {off ? <Badge tone="red">Cancelled</Badge> : m.no_show ? <Badge tone="amber">No-show</Badge> : null}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted [&_svg]:size-3.5 [&_svg]:text-faint">
          <span>{m.title}</span>
          <span className="flex min-w-0 items-center gap-1.5">
            {PLACE_ICON[m.place]} <span className="min-w-0 wrap-anywhere">{m.place === "phone" ? m.phone : m.place === "address" ? m.place_at : PLACE.video}</span>
          </span>
          {host ? <span>Host: {host}</span> : null}
        </p>
        {m.note ? <p className="mt-1.5 flex gap-1.5 text-body [&_svg]:mt-0.5 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-faint"><AlignLeft /><span className="min-w-0 whitespace-pre-wrap wrap-anywhere">{m.note}</span></p> : null}
      </div>
      <span className="ml-auto flex items-center gap-1">
        {off || over ? null : <Join m={m} />}
        {items.length ? <Menu label={`Actions, ${m.name}`} icon={<MoreHorizontal size={16} />} items={items} /> : null}
      </span>
      {changing ? <ChangeMeeting m={m} onClose={() => setChanging(false)} onSaved={() => { setChanging(false); reload(); }} /> : null}
    </li>
  );
}

/** Opens the video call, or calls the number. */
export function Join({ m }: { m: { place: Place; place_at: string; phone: string | null } }) {
  if (m.place === "address") return null;
  const video = m.place === "video";
  return (
    <a
      href={video ? m.place_at : `tel:${m.phone}`}
      {...(video ? { target: "_blank", rel: "noreferrer" } : {})}
      data-kind="ghost"
      className="inline-flex min-h-8 items-center gap-1.5 border border-line-strong px-3 font-medium transition-[background-color,transform] duration-[var(--duration-fast)] hover:bg-hover active:scale-[0.97]"
    >
      {video ? <Video size={14} /> : <Phone size={14} />} {video ? "Join" : "Call"}
    </a>
  );
}

// Meeting types -----------------------------------------------------------------------------------------------------------

function Types({ types, reload }: { types: Type[]; reload: () => void }) {
  const { sb, ws } = useApp();
  const [open, setOpen] = useState<Type | "new" | null>(null);
  async function remove(t: Type) {
    const forms = t.active ? await formsWith(sb, ws.id, [t.id]).catch(() => []) : [];
    if (!(await askConfirm(`Delete “${t.name}”?`, { body: `Its link stops working. Booked meetings are kept.${forms.length ? ` ${NO_CALENDAR(forms)}` : ""}`, ok: "Delete", danger: true }))) return;
    if (await attempt(() => sb.from("meeting_types").delete().eq("id", t.id).select("id"), "Couldn't delete it")) reload();
  }
  return (
    <Section
      icon={<LinkIcon />}
      label="Meeting types"
      count={types.length || undefined}
    >
      <HeaderAction>
        <Button onClick={() => setOpen("new")}>
          <Plus size={14} /> New meeting type
        </Button>
      </HeaderAction>
      <Sheet
        label="Meeting types"
        lines={8}
        min={680}
        cols={[{ label: "Meeting type", icon: <Tag /> }, { label: "Length", icon: <Clock />, width: 96 }, { label: "Location", icon: <MapPin /> }, { label: "Booking link", icon: <LinkIcon /> }, { label: "Bookings", icon: <CalendarCheck />, width: 108 }, { label: "Actions", hideLabel: true, width: 84 }]}
        rows={types.map((t) => ({
          key: t.id,
          open: () => setOpen(t),
          cells: [
            <span key="n" className={t.active ? "" : "text-muted"}>{t.name}</span>,
            <span key="m" className="tabular-nums">{t.minutes} min</span>,
            <span key="p" className="flex items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:text-faint">
              {PLACE_ICON[t.place]} {PLACE[t.place]}
            </span>,
            t.active ? (
              <button key="l" type="button" aria-label={`Copy link, ${t.name}`} onClick={() => void copyLink(bookLink(t.slug), "Booking link copied")} className="flex items-center gap-1.5 text-left text-muted hover:text-ink [&_svg]:text-faint">
                <Copy size={13} /> <span className="min-w-0 wrap-anywhere">/book/{t.slug}</span>
              </button>
            ) : (
              <span key="l" className="text-faint">Off</span>
            ),
            <span key="s" className="flex"><Switch on={t.active} label={`${t.name}, bookings`} onChange={async (on) => (on || (await fineFor(sb, ws.id, t.id, t.name))) && (await attempt(() => sb.from("meeting_types").update({ active: on }).eq("id", t.id).select("id"))) && reload()} /></span>,
            <span key="a" className="flex justify-end">
              {t.active ? (
                <IconButton label={`Open ${t.name}`} className="size-7" onClick={() => window.open(`/book/${t.slug}`, "_blank", "noopener")}>
                  <ExternalLink size={14} />
                </IconButton>
              ) : null}
              <Menu
                label={`Actions for ${t.name}`}
                icon={<MoreHorizontal size={15} />}
                items={[
                  { label: "Edit", icon: <Pencil size={14} />, onClick: () => setOpen(t) },
                  { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove(t) },
                ]}
              />
            </span>,
          ],
        }))}
      />
      {open ? <TypeForm of={open === "new" ? null : open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload(); }} /> : null}
    </Section>
  );
}

/** The rest of the team's links: an owner or admin can copy one, or turn it off while someone is away. */
function TeamTypes({ team, me }: { team: { value: string; label: string }[]; me: string }) {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => must(await sb.from("meeting_types").select("id, owner_id, slug, name, minutes, place, active").eq("workspace_id", ws.id).neq("owner_id", me).order("owner_id").order("created_at")) as (Pick<Type, "id" | "slug" | "name" | "minutes" | "place" | "active"> & { owner_id: string })[], `meetings-team:${ws.id}`, `scr:${ws.id}:meetings-team`);
  if (rec.error) return <ErrorNote message={rec.error} />;
  if (!rec.data?.length) return null;
  return (
    <Section icon={<Users />} label="Team" count={rec.data.length}>
      <Sheet
        label="Team meeting types"
        lines={3}
        min={560}
        cols={[{ label: "Team member", icon: <User /> }, { label: "Meeting type", icon: <Tag /> }, { label: "Booking link", icon: <LinkIcon /> }, { label: "Bookings", icon: <CalendarCheck />, width: 108 }]}
        rows={rec.data.map((t) => {
          const who = team.find((x) => x.value === t.owner_id)?.label ?? "";
          return {
            key: t.id,
            cells: [
              <span key="w" className="wrap-anywhere">{who}</span>,
              <span key="n" className={t.active ? "" : "text-muted"}>{t.name}, {t.minutes} min</span>,
              t.active ? (
                <button key="l" type="button" aria-label={`Copy link, ${t.name} with ${who}`} onClick={() => void copyLink(bookLink(t.slug), "Booking link copied")} className="flex items-center gap-1.5 text-left text-muted hover:text-ink [&_svg]:text-faint">
                  <Copy size={13} /> <span className="min-w-0 wrap-anywhere">/book/{t.slug}</span>
                </button>
              ) : <span key="l" className="text-faint">Off</span>,
              <span key="s" className="flex"><Switch on={t.active} label={`${t.name} with ${who}, bookings`} onChange={async (on) => (on || (await fineFor(sb, ws.id, t.id, t.name))) && (await attempt(() => sb.from("meeting_types").update({ active: on }).eq("id", t.id).select("id").single())) && rec.reload()} /></span>,
            ],
          };
        })}
      />
    </Section>
  );
}

function TypeForm({ of, onClose, onSaved }: { of: Type | null; onClose: () => void; onSaved: () => void }) {
  const { sb, ws } = useApp();
  const [t, setT] = useState(of ?? { slug: "", name: "", description: "", minutes: 30, place: "phone" as Place, place_at: "" });
  // The address follows the name until someone types their own.
  const [own, setOwn] = useState(Boolean(of));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (part: Partial<Type>) => {
    setT({ ...t, ...part });
    setError("");
  };
  const slug = own ? t.slug : slugFrom(t.name ? `${ws.name}-${t.name}` : "").replace(/^-|-$/g, "");
  async function save() {
    if (busy) return;
    const at = t.place_at.trim();
    if (!t.name.trim()) return setError("Name required");
    if (t.place === "video" && !/^https:\/\/\S+$/.test(at)) return setError("Video link starting with https:// required");
    if (t.place === "address" && !at) return setError("Address required");
    if (!slugOk(slug)) return setError("Link of at least 3 letters or numbers required");
    setBusy(true);
    const row = { slug, name: t.name.trim(), description: t.description.trim(), minutes: t.minutes, place: t.place, place_at: t.place === "phone" ? "" : at };
    const put = (r: typeof row) => (of ? sb.from("meeting_types").update(r).eq("id", of.id) : sb.from("meeting_types").insert({ ...r, workspace_id: ws.id }));
    let { error: failed } = await put(row);
    // Another agency has the link we suggested. Nobody chose it, so it gets a short ending instead of a complaint.
    if (failed?.code === "23505" && !own) ({ error: failed } = await put({ ...row, slug: `${slug.slice(0, 45)}-${1000 + Math.floor(Math.random() * 9000)}` }));
    setBusy(false);
    if (!failed) {
      onSaved();
      if (of && (of.place !== row.place || of.place_at !== row.place_at)) await moveAlong(sb, of.id, row);
      return;
    }
    setError(failed.code === "23505" ? "This link is already in use" : "Couldn't save. Please try again.");
  }
  return (
    <Modal
      title={of ? "Meeting type" : "New meeting type"}
      onClose={onClose}
      submit
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} onClick={() => void save()}>
            <Check size={14} /> Save
          </Button>
        </>
      }
    >
      <Field icon={<Tag />} label="Name">
        <Input aria-label="Name" autoFocus maxLength={80} value={t.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field icon={<Clock />} label="Length">
        <Segmented value={String(t.minutes)} onChange={(v) => set({ minutes: Number(v) })} options={[15, 30, 45, 60, 90].map((n) => ({ value: String(n), label: `${n} min` }))} />
      </Field>
      <Field icon={<MapPin />} label="Location">
        <Segmented value={t.place} onChange={(place) => set({ place, place_at: "" })} options={(Object.keys(PLACE) as Place[]).map((p) => ({ value: p, label: PLACE[p], icon: PLACE_ICON[p] }))} />
      </Field>
      {t.place === "phone" ? null : (
        <Field icon={PLACE_ICON[t.place]} label={t.place === "video" ? "Video link" : "Address"}>
          <Input aria-label={t.place === "video" ? "Video link" : "Address"} maxLength={500} placeholder={t.place === "video" ? "https://" : ""} value={t.place_at} onChange={(e) => set({ place_at: e.target.value })} />
        </Field>
      )}
      <Field icon={<LinkIcon />} label="Booking link">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-muted">/book/</span>
          <Input aria-label="Booking link" className="min-w-40 flex-1" maxLength={50} value={slug} onChange={(e) => { setOwn(true); set({ slug: slugFrom(e.target.value) }); }} />
        </span>
      </Field>
      <Field icon={<AlignLeft />} label="Description (optional)">
        <TextArea aria-label="Description" rows={2} maxLength={500} value={t.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}

/** A new video link or address, for the meetings already booked as well. Each of those clients gets one email. */
async function moveAlong(sb: SupabaseClient, type: string, to: { place: Place; place_at: string }) {
  const { data } = await sb.from("meetings").select("id, place, place_at").eq("type_id", type).eq("status", "booked").gt("start_at", new Date().toISOString()).limit(200);
  const old = ((data ?? []) as { id: string; place: Place; place_at: string }[]).filter((m) => m.place !== to.place || m.place_at !== to.place_at);
  if (!old.length) return;
  const many = old.length === 1 ? "One booked meeting" : `${old.length} booked meetings`;
  if (!(await askConfirm(`Update ${many.toLowerCase()} too?`, { body: `${many} from this link still ${old.length === 1 ? "has" : "have"} the previous location. Each client gets an email with the new one.`, ok: "Update", cancel: "Keep as booked" }))) return;
  let missed = 0;
  for (const m of old) if ((await withRetry(() => sb.rpc("meeting_change", { p_id: m.id, p_place: to.place, p_place_at: to.place_at }))).error) missed++;
  notify(missed ? `${missed} of ${old.length} could not be updated. Please change them in the list` : `${many} updated`);
}

// Availability ------------------------------------------------------------------------------------------------------------

const HALF = 30;
const at = (m: number) => fmtParts(new Date(2026, 0, 1, 0, m), { hour: "numeric", minute: "2-digit" });
const times = (from: number, to: number, now: number) => [...new Set([...Array.from({ length: 49 }, (_, i) => i * HALF), now])].filter((m) => (m >= from && m <= to) || m === now).sort((a, b) => a - b).map((m) => ({ value: m, label: at(m) }));
const weekday = (d: number) => fmtParts(new Date(2026, 1, 1 + d), { weekday: "long" });
const pick = (list: [number, string][], now: number) => (list.some(([v]) => v === now) ? list : [...list, [now, String(now)] as [number, string]]).map(([value, label]) => ({ value, label }));
const NOTICE: [number, string][] = [[0, "None"], [60, "1 hour"], [120, "2 hours"], [240, "4 hours"], [720, "12 hours"], [1440, "1 day"], [2880, "2 days"], [10080, "1 week"]];
const GAP: [number, string][] = [[0, "None"], [5, "5 minutes"], [10, "10 minutes"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"]];
const AHEAD: [number, string][] = [[7, "1 week"], [14, "2 weeks"], [30, "30 days"], [60, "60 days"], [90, "90 days"]];
const LIMIT: [number, string][] = [[0, "None"], ...[1, 2, 3, 4, 5, 6, 8, 10].map((n): [number, string] => [n, `${n} ${n === 1 ? "meeting" : "meetings"}`])];

function Availability({ saved, who, reload }: { saved: Hours; who: string; reload: () => void }) {
  const { sb, ws, session } = useApp();
  const own = who === session.user.id;
  const [h, setH] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const set = (part: Partial<Hours>) => {
    setH({ ...h, ...part });
    setError("");
  };
  const setDay = (d: number, list: Stretch[]) => set({ week: h.week.map((x, i) => (i === d ? list : x)) });
  const setOne = (d: number, i: number, r: Stretch) => setDay(d, h.week[d]!.map((x, j) => (j === i ? r : x)));
  const same = JSON.stringify(h) === JSON.stringify(saved);
  async function save() {
    if (busy) return;
    const bad = weekProblem(h.week);
    if (bad) return setError(`${bad.why === "order" ? "End time before start time" : "Overlapping hours"} on ${weekday(bad.day)}`);
    setBusy(true);
    const { timezone, week, gap, notice, ahead, per_day } = h;
    // Days that are over only take up room.
    const today = zoned(Date.now(), timezone).date;
    const off = h.off.filter((d) => d >= today);
    const row = { timezone, week, gap, notice, ahead, per_day, off, ...(own ? { saved_at: new Date().toISOString() } : {}) };
    const ok = await attempt(() => sb.from("hours").update(row).eq("workspace_id", ws.id).eq("user_id", who).select("user_id").single());
    const fresh = off.filter((d) => !saved.off.includes(d));
    const booked = ok && fresh.length ? await bookedOn(sb, who, fresh, timezone).catch(() => []) : [];
    setBusy(false);
    if (!ok) return;
    reload();
    // A day off takes no new bookings and leaves the ones it has, so they're named here.
    if (booked.length) await tell(booked.length === 1 ? "One meeting is already booked on a day off" : `${booked.length} meetings are already booked on days off`, `${booked.slice(0, 10).map((m) => `${when(m.start_at)}: ${m.title} with ${m.name}`).join("\n")}${booked.length > 10 ? `\n${booked.length - 10} more` : ""}\n\nThey stay booked. They can be cancelled or given to a teammate in Meetings.`);
  }
  const order = Array.from({ length: 7 }, (_, i) => (i + firstDayOfWeek()) % 7);
  return (
    <div className="space-y-10">
      {error ? <ErrorNote message={error} /> : null}
      <Section icon={<Clock />} label="Weekly hours">
        <ul className="mt-1 divide-y divide-line-light">
          {order.map((d) => {
            const list = h.week[d]!;
            const end = list.at(-1)?.[1] ?? 0;
            return (
              <li key={d} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-2">
                <span className="flex min-h-8 w-36 items-center gap-3">
                  <Switch on={list.length > 0} label={weekday(d)} onChange={(on) => setDay(d, on ? [[540, 1020]] : [])} />
                  <span className={list.length ? "font-medium" : "text-muted"}>{weekday(d)}</span>
                </span>
                {list.length ? (
                  <div className="min-w-0 flex-1 basis-64 space-y-1">
                    {list.map(([from, to], i) => (
                      <div key={i} className="flex flex-wrap items-center gap-2">
                        <Select className={`${quiet} !w-28`} ariaLabel={`${weekday(d)}, start`} value={from} options={times(i ? list[i - 1]![1] + HALF : 0, 1410, from)} onChange={(v) => setOne(d, i, [v, to > v ? to : Math.min(1440, v + 60)])} />
                        <span className="text-muted">to</span>
                        <Select className={`${quiet} !w-28`} ariaLabel={`${weekday(d)}, end`} value={to} options={times(from + HALF, 1440, to)} onChange={(v) => setOne(d, i, [from, v])} />
                        {list.length > 1 ? (
                          <IconButton label={`Remove hours, ${weekday(d)}`} onClick={() => setDay(d, list.filter((_, j) => j !== i))}>
                            <X size={14} />
                          </IconButton>
                        ) : null}
                        {i === list.length - 1 && list.length < 3 && end <= 1350 ? (
                          <IconButton label={`Add hours, ${weekday(d)}`} onClick={() => setDay(d, [...list, [end + 60 > 1410 ? end + HALF : end + 60, Math.min(1440, end + 180)]])}>
                            <Plus size={14} />
                          </IconButton>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="flex min-h-8 items-center px-2 text-faint">Unavailable</span>
                )}
              </li>
            );
          })}
        </ul>
      </Section>
      <Section icon={<Sliders />} label="Booking rules">
        <div className="mt-1 space-y-0.5">
          <Property icon={<Globe />} label="Time zone">
            <Select className={quiet} ariaLabel="Time zone" value={h.timezone} onChange={(timezone) => set({ timezone })} options={[...new Set([h.timezone, ...Intl.supportedValuesOf("timeZone")])].map((z) => ({ value: z, label: z.replaceAll("_", " ") }))} />
          </Property>
          <Property icon={<Hourglass />} label="Gap after meetings">
            <Select className={quiet} ariaLabel="Gap after meetings" value={h.gap} onChange={(gap) => set({ gap })} options={pick(GAP, h.gap)} />
          </Property>
          <Property icon={<CalendarClock />} label="Minimum notice">
            <Select className={quiet} ariaLabel="Minimum notice" value={h.notice} onChange={(notice) => set({ notice })} options={pick(NOTICE, h.notice)} />
          </Property>
          <Property icon={<CalendarDays />} label="Booking window">
            <Select className={quiet} ariaLabel="Booking window" value={h.ahead} onChange={(ahead) => set({ ahead })} options={pick(AHEAD, h.ahead)} />
          </Property>
          <Property icon={<Hash />} label="Daily limit">
            <Select className={quiet} ariaLabel="Daily limit" value={h.per_day ?? 0} onChange={(n) => set({ per_day: n || null })} options={pick(LIMIT, h.per_day ?? 0)} />
          </Property>
        </div>
      </Section>
      <Section
        icon={<Ban />}
        label="Days off"
        count={h.off.length || undefined}
        actions={
          <Button variant="plain" onClick={() => setAdding(true)}>
            <Plus size={14} /> Add days
          </Button>
        }
      >
        {h.off.length ? (
          <ul className="mt-2 flex flex-wrap gap-2">
            {h.off.map((d) => (
              <li key={d} className="flex items-center gap-1 rounded-md bg-gray-soft py-0.5 pr-0.5 pl-2.5">
                {day(d)}
                <IconButton label={`Remove ${day(d)}`} className="!size-7" onClick={() => set({ off: h.off.filter((x) => x !== d) })}>
                  <X size={13} />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-muted">No days off</p>
        )}
        {adding ? (
          <DaysOff had={h.off} tz={h.timezone} onClose={() => setAdding(false)} onAdd={(off) => { set({ off }); setAdding(false); }} />
        ) : null}
      </Section>
      {same && (saved.saved_at || !own) ? null : (
        <HeaderAction>
          {same ? null : (
            <Button variant="ghost" onClick={() => { setH(saved); setError(""); }}>
              Discard
            </Button>
          )}
          <Button busy={busy} onClick={() => void save()}>
            <CalendarCheck size={14} /> {same ? "Confirm availability" : "Save changes"}
          </Button>
        </HeaderAction>
      )}
    </div>
  );
}

/** Someone's meetings on these days, in their own time zone. */
async function bookedOn(sb: SupabaseClient, who: string, days: string[], tz: string) {
  const rows = must(await sb.from("meetings").select("title, name, start_at").eq("host_id", who).eq("status", "booked").gt("end_at", new Date().toISOString()).order("start_at").limit(500)) as { title: string; name: string; start_at: string }[];
  return rows.filter((m) => days.includes(zoned(Date.parse(m.start_at), tz).date));
}

const MOST_OFF = 100;
/** One day, or a whole holiday. */
function DaysOff({ had, tz, onAdd, onClose }: { had: string[]; tz: string; onAdd: (off: string[]) => void; onClose: () => void }) {
  const [today] = useState(() => zoned(Date.now(), tz).date);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  function add() {
    if (!from) return setError("First day required");
    if (to && to < from) return setError("Last day before first day");
    const off = [...new Set([...had.filter((d) => d >= today), ...daysFrom(from, to || from, MOST_OFF)])].sort();
    if (off.length > MOST_OFF) return setError(`Up to ${MOST_OFF} days off`);
    onAdd(off);
  }
  return (
    <Modal title="Days off" onClose={onClose} submit footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={add}><Plus size={14} /> Add</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="First day"><Input aria-label="First day" type="date" autoFocus min={today} value={from} onChange={(e) => { setFrom(e.target.value); setError(""); }} /></Field>
        <Field label="Last day (optional)"><Input aria-label="Last day" type="date" min={from || today} value={to} onChange={(e) => { setTo(e.target.value); setError(""); }} /></Field>
      </div>
      {error ? <ErrorNote message={error} /> : null}
    </Modal>
  );
}
