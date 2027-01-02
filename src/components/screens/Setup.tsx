"use client";

import Link from "next/link";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { useRef, useState, useSyncExternalStore } from "react";
import { useDb, useMail, useStripeReady } from "../Db";
import { SetupFigure } from "../figures";
import type { Answer } from "../figures/kit";
import { ArrowLeft, ArrowRight, Briefcase, Building, Calendar, ChartColumn, CircleDashed, Clock, Crown, Dollar, Globe, Handshake, LinkIcon, LogOut, Mail, MapPin, MoreHorizontal, Plus, Refresh, SearchIcon, Sliders, Target, User, Users } from "../Icons";
import { Mark } from "../Mark";
import { Select } from "../Select";
import { arrowNav, Avatar, Badge, Button, Checkbox, CopyButton, ErrorNote, Field, IconButton, Input, inputClass, Loading, must, Notice, Property, TextArea, useLoad, type Workspace } from "../ui";
import { UndoHost } from "../Undo";
import { brandVars } from "@/lib/brand";
import { canTakePayments, COUNTRIES, guessCountry, noPayments } from "@/lib/countries";
import { firstDayOfWeek, fmtParts } from "@/lib/format";
import { plainError } from "@/lib/plainError";
import { type Every, EVERIES, EVERY_LABEL } from "@/lib/quotes";
import { after, ANY, before, CLIENTS, CURRENCIES, firstRows, FOCUS, guessAgency, guessCurrency, parseEmails, readProfile, readSetup, ROLES, rowProblem, stepsFor, TEAMS, type Profile, type Row, type Step } from "@/lib/setup";
import type { Stretch } from "@/lib/slots";
import { BrandFields, BrandPreview, kitOf, lookUp, PLAIN_KIT, type Kit } from "./BrandFields";
import { MoneyInput } from "./QuoteLines";
import { useStripeAccount } from "./SettingsStripe";

const TITLE: Record<Step, string> = { role: "Your role", size: "Agency size", agency: "Agency details", brand: "Agency brand", services: "Services", payments: "Payments", availability: "Meeting availability", team: "Team", done: "Setup complete" };
const FORM = "setup-step";
const zoneHere = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

type Known = { id: string | null; name: string; site: string; country: string; currency: string; kit: Kit; services: string[]; note: string; step: Step; profile: Profile };

/** The first answers come before there's an agency to keep them with, so a reload finds them here. */
const EARLY = "flexmatica:profile";
const early = () => { try { return readProfile(JSON.parse(sessionStorage.getItem(EARLY) ?? "null")); } catch { return {}; } };
type Props = { ws: Workspace | null; session: Session; onDone: (id: string, home: boolean) => void };

/** The guide after sign-up, one page a step, each kept as it's finished. An owner who left halfway comes back to their step. */
export function Setup({ ws, ...rest }: Props) {
  const sb = useDb();
  const [guess] = useState(() => guessAgency(rest.session.user.email ?? ""));
  const kept = useLoad(async (): Promise<Known> => {
    if (!ws) return { id: null, name: guess.name, site: guess.site, country: guessCountry(zoneHere()), currency: guessCurrency(zoneHere()), kit: PLAIN_KIT, services: [], note: "", step: "role", profile: early() };
    const row = must(await sb.from("workspaces").select("brand, logo, setup, profile").eq("id", ws.id).single()) as { brand: unknown; logo: string | null; setup: unknown; profile: unknown };
    const kit = kitOf(row);
    const saved = readSetup(row.setup);
    return { id: ws.id, name: ws.name, site: kit.brand.site, country: ws.country ?? guessCountry(ws.timezone), currency: ws.currency, kit, services: saved?.services ?? [], note: "", step: saved?.step ?? "role", profile: readProfile(row.profile) };
  }, `setup:${ws?.id}`);
  if (kept.error) return <main className="min-h-dvh bg-shell p-6"><ErrorNote message={kept.error} /></main>;
  if (!kept.data) return <main className="min-h-dvh bg-shell p-6"><Loading /></main>;
  return <Guide sb={sb} first={kept.data} {...rest} />;
}

type Shared = { sb: SupabaseClient; known: Known & { id: string }; session: Session; next: (part?: Partial<Known>) => Promise<void>; back: (() => void) | null };

function Guide({ sb, first, session, onDone }: { sb: SupabaseClient; first: Known } & Omit<Props, "ws">) {
  const stripe = useStripeReady();
  const [known, setKnown] = useState<Known>(() => ({ ...first, step: first.step === "done" || (stepsFor(stripe, first.profile.team) as readonly Step[]).includes(first.step) ? first.step : "services" }));
  const steps = stepsFor(stripe, known.profile.team);
  const [leaving, setLeaving] = useState(false);
  const { step, id } = known;
  const email = session.user.email ?? "";
  const keep = async (step_: Step, services: string[], ws: string) => {
    const { error } = await sb.from("workspaces").update({ setup: { step: step_, services } }).eq("id", ws);
    if (error) throw new Error(plainError(error.message, "Couldn't save"));
  };
  async function go(to: Step, part: Partial<Known> = {}) {
    const now = { ...known, ...part, step: to };
    // Only the place is lost if this fails, never an answer.
    if (now.id) await keep(to, now.services, now.id).catch(() => undefined);
    setKnown(now);
  }
  async function leave() {
    if (!id || leaving) return;
    setLeaving(true);
    const { error } = await sb.from("workspaces").update({ setup: null }).eq("id", id);
    if (error) return setLeaving(false);
    // Finished, it opens Home, wherever Stripe sent them back to. Left early, they get the page they came for.
    onDone(id, step === "done");
  }
  const at = (steps as readonly Step[]).indexOf(step);
  const behind = before(step, steps);
  const shared = { sb, session, next: (part?: Partial<Known>) => go(after(step, stepsFor(stripe, (part?.profile ?? known.profile).team)), part), back: behind ? () => void go(behind) : null };
  const page = {
    head: (
      <header className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2 sm:px-6">
        <Mark size={24} />
        {step === "done" ? <span className="flex-1" /> : (
          <div role="progressbar" aria-label="Setup" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={at + 1} aria-valuetext={`${at + 1} of ${steps.length}`} className="flex flex-1 items-center gap-1">
            {steps.map((s, i) => (
              <span key={s} className={`h-1 w-full max-w-7 rounded-round transition-colors duration-[var(--duration-normal)] ${i <= at ? "bg-ink" : "bg-line-strong"}`} />
            ))}
          </div>
        )}
        {id && step !== "done" ? <Button variant="plain" busy={leaving} onClick={() => void leave()}>Finish later</Button> : null}
        <IconButton label={`Sign out ${email}`} align="end" onClick={() => void sb.auth.signOut()}>
          <LogOut size={14} />
        </IconButton>
      </header>
    ),
    step,
    look: known.kit,
  };
  const all = { ...shared, page, known: known as Shared["known"] };
  return (
    <>
      {step === "role" ? <RoleStep {...all} known={known} /> : null}
      {step === "size" ? <SizeStep {...all} known={known} /> : null}
      {step === "agency" ? <Agency key="agency" {...all} known={known} onRead={(part) => setKnown((k) => ({ ...k, ...part }))} /> : null}
      {step === "brand" ? <BrandStep {...all} /> : null}
      {step === "services" ? <ServicesStep {...all} /> : null}
      {step === "payments" ? <PaymentsStep {...all} /> : null}
      {step === "availability" ? <AvailabilityStep {...all} /> : null}
      {step === "team" ? <TeamStep {...all} /> : null}
      {step === "done" ? (
        <Page {...page} stage={<Figure name="signed" answer={{}} look={known.kit} />} foot={<Button autoFocus busy={leaving} onClick={() => void leave()}>Open Flexmatica <ArrowRight size={14} /></Button>}>
          <p className="text-muted wrap-anywhere">{known.name}</p>
        </Page>
      ) : null}
      <UndoHost />
    </>
  );
}

type PageProps = { head: React.ReactNode; step: Step; look: Kit; stage: React.ReactNode; foot: React.ReactNode; note?: string; error?: string; children: React.ReactNode };
type StepProps = Shared & { page: Pick<PageProps, "head" | "step" | "look"> };

const WIDE = "(min-width: 1024px)";
const watchWidth = (run: () => void) => { const m = window.matchMedia(WIDE); m.addEventListener("change", run); return () => m.removeEventListener("change", run); };

/** One step: its title, its fields and its buttons on the left, and a figure that answers them on the right. */
function Page({ head, step, stage, foot, note, error, children }: PageProps) {
  const wide = useSyncExternalStore(watchWidth, () => window.matchMedia(WIDE).matches);
  return (
    <main className="flex h-dvh bg-shell lg:gap-3 lg:p-3">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-panel lg:rounded-lg lg:shadow-card">
        {head}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-8 sm:px-10">
          <div className="mx-auto w-full max-w-[520px] lg:pt-[clamp(16px,8vh,88px)]">
            {wide || step === "brand" ? null : <div className="-mt-2">{stage}</div>}
            <div key={step} className="rise space-y-6">
              <h1 className="slab text-[30px] leading-[1.1]">{TITLE[step]}</h1>
              {note ? <Notice message={note} /> : null}
              {children}
              {error ? <ErrorNote message={error} /> : null}
              <div className="flex flex-wrap items-center gap-2">{foot}</div>
              {!wide && step === "brand" ? stage : null}
            </div>
          </div>
        </div>
      </div>
      {wide ? <div className="flex min-w-0 flex-1 items-center justify-center overflow-y-auto p-6">{stage}</div> : null}
    </main>
  );
}

/** A figure in the agency's color, once there is one. */
function Figure({ name, answer, look }: { name: Parameters<typeof SetupFigure>[0]["name"]; answer: Answer; look: Kit }) {
  return (
    <div className="stage-in mx-auto w-full max-w-[260px] [--figure-plate:var(--bg-primary)] lg:max-w-[560px] lg:[--figure-plate:var(--bg-shell)]" style={look.brand.site || look.logo ? (brandVars(look.brand) as React.CSSProperties) : undefined}>
      <SetupFigure name={name} answer={answer} />
    </div>
  );
}

function Back({ onClick }: { onClick: (() => void) | null }) {
  return onClick ? (
    <Button variant="ghost" onClick={onClick}>
      <ArrowLeft size={14} /> Back
    </Button>
  ) : null;
}
/** The website as it's kept, so "https://www.acme.com/" and "acme.com" are one. */
const bare = (site: string) => site.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

// The owner and their agency's size --------------------------------------------------------------------------------------------

type Focus = NonNullable<Profile["focus"]>;
const ROLE_ICON: Record<NonNullable<Profile["role"]>, React.ReactNode> = { founder: <Crown />, ceo: <Briefcase />, cmo: <Target />, marketing: <ChartColumn />, account: <Handshake />, operations: <Sliders />, specialist: <SearchIcon />, freelancer: <User />, other: <MoreHorizontal /> };

/** One choice out of a few, all on show: tiles with an icon, or a row of short words. */
function Choices<T extends string>({ label, value, options, onChange, icons, className }: { label: string; value: T | undefined; options: { value: T; label: string }[]; onChange: (v: T) => void; icons?: Record<T, React.ReactNode>; className: string }) {
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={(e) => arrowNav(e, options.map((o) => o.value), value ?? options[0]!.value, onChange)} className={`grid ${className}`}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" data-v={o.value} aria-checked={on} tabIndex={on || (!value && !i) ? 0 : -1} onClick={() => onChange(o.value)}
            className={`rounded-md text-[13px] transition-[background-color,box-shadow,color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.97] ${icons ? "flex min-h-20 flex-col items-start justify-between gap-3 p-3 text-left font-medium [&_svg]:size-4" : "min-h-9 px-1"} ${on ? "bg-solid font-medium text-inverted" : `shadow-input hover:shadow-outline-hover ${icons ? "text-ink [&_svg]:text-faint" : "text-muted"}`}`}>
            {icons?.[o.value]}
            <span className="max-w-full wrap-break-word">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

type EarlyProps = Omit<StepProps, "known"> & { known: Known };
/** Keeps a page's answers: with the agency when there is one, else in this tab until there is. */
function useProfile({ sb, known, next }: EarlyProps) {
  const [profile, setProfile] = useState(known.profile);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (part: Profile) => setProfile((p) => ({ ...p, ...part }));
  async function save() {
    if (busy) return;
    setBusy(true);
    if (known.id) {
      const { error: failed } = await sb.from("workspaces").update({ profile }).eq("id", known.id);
      if (failed) {
        setBusy(false);
        return setError(plainError(failed.message, "Couldn't save"));
      }
    } else sessionStorage.setItem(EARLY, JSON.stringify(profile));
    await next({ profile });
  }
  return { profile, set, busy, error, save };
}

function RoleStep(props: EarlyProps) {
  const { page, known } = props;
  const { profile, set, busy, error, save } = useProfile(props);
  return (
    <Page {...page} error={error} stage={<Figure name="roles" answer={{ level: ROLES.findIndex((r) => r.value === profile.role) + 1 }} look={known.kit} />}
      foot={<Button type="submit" form={FORM} busy={busy}>{profile.role ? "Continue" : "Skip"} <ArrowRight size={14} /></Button>}>
      <form id={FORM} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Choices label="Your role" value={profile.role} options={ROLES} icons={ROLE_ICON} onChange={(role) => set({ role })} className="grid-cols-2 gap-2 max-[399px]:[&>:last-child]:col-span-2 min-[400px]:grid-cols-3" />
      </form>
    </Page>
  );
}

function SizeStep(props: EarlyProps) {
  const { page, known, back } = props;
  const { profile, set, busy, error, save } = useProfile(props);
  const values = [TEAMS.findIndex((t) => t.value === profile.team) + 1, Math.max(0, CLIENTS.findIndex((c) => c.value === profile.clients))];
  return (
    <Page {...page} error={error} stage={<Figure name="clients" answer={{ values }} look={known.kit} />}
      foot={<><Button type="submit" form={FORM} busy={busy}>{profile.team || profile.clients ? "Continue" : "Skip"} <ArrowRight size={14} /></Button><Back onClick={back} /></>}>
      <form id={FORM} onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-5">
        <Field icon={<Users />} label="Team members">
          <Choices label="Team members" value={profile.team} options={TEAMS} onChange={(team) => set({ team })} className="grid-cols-3 gap-1.5 sm:grid-cols-6" />
        </Field>
        <Field icon={<Building />} label="Active clients">
          <Choices label="Active clients" value={profile.clients} options={CLIENTS} onChange={(clients) => set({ clients })} className="grid-cols-3 gap-1.5 sm:grid-cols-6" />
        </Field>
      </form>
    </Page>
  );
}

// The agency -----------------------------------------------------------------------------------------------------------------

function Agency({ sb, known, next, back, page, onRead }: Omit<StepProps, "known"> & { known: Known; onRead: (part: Partial<Known>) => void }) {
  const stripe = useStripeReady();
  const [name, setName] = useState(known.name);
  const [site, setSite] = useState(known.site);
  const [country, setCountry] = useState(known.country);
  const [currency, setCurrency] = useState(known.currency);
  const [focus, setFocus] = useState<Focus>(known.profile.focus ?? ANY);
  const [busy, setBusy] = useState<"" | "save" | "read">("");
  const [error, setError] = useState("");
  async function save() {
    if (busy || !name.trim()) return;
    if (!country) return setError("Country required");
    setBusy("save");
    setError("");
    let id = known.id;
    if (!id) {
      const { data, error: failed } = await sb.rpc("create_workspace", { p_name: name, p_timezone: zoneHere() });
      if (failed) {
        setBusy("");
        return setError(plainError(failed.message, "Couldn't create it"));
      }
      id = data as string;
      // Kept at once: a second press after a problem below must not make a second agency.
      onRead({ id });
    }
    const profile = { ...known.profile, focus };
    const { error: failed } = await sb.from("workspaces").update({ name: name.trim(), country, currency, profile, setup: { step: "agency", services: known.services } }).eq("id", id);
    if (failed) {
      setBusy("");
      return setError(plainError(failed.message, "Couldn't save"));
    }
    sessionStorage.removeItem(EARLY);
    const part: Partial<Known> = { id, name: name.trim(), site: site.trim(), country, currency, profile, note: "" };
    // The same website isn't read twice, so going back here never undoes a color that was changed.
    if (site.trim() && bare(site) !== known.kit.brand.site) {
      setBusy("read");
      try {
        const { note, services, ...kit } = await lookUp(sb, id, site, known.kit);
        Object.assign(part, { kit, services, note, site: kit.brand.site });
      } catch (e) {
        part.note = e instanceof Error ? e.message : String(e);
      }
    }
    await next(part);
  }
  const reading = busy === "read";
  return (
    <Page {...page} error={error} stage={<Figure name={reading ? "reader" : "office"} look={page.look} answer={reading ? { busy: true } : { level: name.trim() ? Math.min(5, 1 + Math.floor(name.trim().length / 3)) : 0, values: [/\w\.\w{2,}/.test(site) ? 1 : 0] }} />}
      foot={<><Button type="submit" form={FORM} busy={!!busy}>{reading ? "Reading your website" : <>Continue <ArrowRight size={14} /></>}</Button>{busy ? null : <Back onClick={back} />}</>}>
      <form id={FORM} onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-4">
        <Field icon={<Building />} label="Agency name">
          <Input aria-label="Agency name" autoFocus required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field icon={<Globe />} label="Website">
          <Input aria-label="Website" inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="youragency.com" maxLength={300} value={site} onChange={(e) => setSite(e.target.value)} />
        </Field>
        <Field icon={<Target />} label="Specialty">
          <Select<Focus> className={inputClass} ariaLabel="Specialty" value={focus} onChange={setFocus} options={FOCUS} />
        </Field>
        <Field icon={<MapPin />} label="Country">
          <Select className={inputClass} ariaLabel="Country" value={country} onChange={(c) => { setCountry(c); setError(""); }} options={COUNTRIES} />
        </Field>
        {stripe ? <Notice message={noPayments(country)} /> : null}
        <Field icon={<Dollar />} label="Currency">
          <Select className={inputClass} ariaLabel="Currency" value={currency} onChange={setCurrency} options={[...new Set([currency, ...CURRENCIES])].map((c) => ({ value: c, label: c }))} />
        </Field>
      </form>
    </Page>
  );
}

// The brand --------------------------------------------------------------------------------------------------------------------

function BrandStep({ sb, known, next, back, page }: StepProps) {
  const [kit, setKit] = useState(known.kit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy) return;
    setBusy(true);
    const { error: failed } = await sb.from("workspaces").update(kit).eq("id", known.id);
    if (!failed) return next({ kit });
    setBusy(false);
    setError(plainError(failed.message, "Couldn't save"));
  }
  return (
    <Page {...page} note={known.note} error={error}
      stage={<div className="stage-in w-full max-w-[560px]"><BrandPreview agency={known.name} currency={known.currency} kit={kit} /></div>}
      foot={<><Button busy={busy} onClick={() => void save()}>Continue <ArrowRight size={14} /></Button><Back onClick={back} /></>}>
      <BrandFields kit={kit} onChange={setKit} />
    </Page>
  );
}

// Services ---------------------------------------------------------------------------------------------------------------------

type Service = { id: string; name: string; every: Every; price: number };

function ServicesStep(props: StepProps) {
  const { sb, known, page } = props;
  const saved = useLoad(async () => must(await sb.from("services").select("id, name, every, price").eq("workspace_id", known.id).is("rate", null).order("created_at")) as Service[], `${known.id}:setup-services`);
  if (!saved.data) return <Page {...page} error={saved.error} foot={null} stage={<Figure name="parcels" answer={{ level: 0 }} look={known.kit} />}><Loading /></Page>;
  return <ServiceRows {...props} saved={saved.data} />;
}

function ServiceRows({ sb, known, next, back, page, saved }: StepProps & { saved: Service[] }) {
  const [rows, setRows] = useState<Row[]>(() => firstRows(saved, known.services, known.profile.focus));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [bad, setBad] = useState<ReturnType<typeof rowProblem>>(null);
  const list = useRef<HTMLUListElement>(null);
  const count = useRef(0);
  const set = (key: string, part: Partial<Row>) => {
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...part } : r)));
    setBad(null);
    setError("");
  };
  const focus = (key: string, what: string) => requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>(`[data-row="${key}"] [aria-label="${what}"]`)?.focus());
  const add = () => {
    const key = `own-${++count.current}`;
    setRows((all) => [...all, { key, on: true, name: "", every: "month", price: 0 }]);
    focus(key, "Service name");
  };
  async function save() {
    if (busy) return;
    const problem = rowProblem(rows);
    if (problem) {
      setBad(problem);
      return focus(problem.key, problem.need === "name" ? "Service name" : "Price");
    }
    setBusy(true);
    try {
      // One after another, so they're listed in the order they're in here.
      for (const r of rows) {
        const row = { name: r.name.trim(), every: r.every, price: r.price };
        if (r.id && !r.on) {
          must(await sb.from("services").delete().eq("id", r.id).select("id"));
          setRows((all) => all.map((x) => (x.key === r.key ? { ...x, id: undefined } : x)));
        } else if (r.id) must(await sb.from("services").update(row).eq("id", r.id).select("id"));
        else if (r.on) {
          const [made] = must(await sb.from("services").insert({ ...row, workspace_id: known.id }).select("id")) as { id: string }[];
          setRows((all) => all.map((x) => (x.key === r.key ? { ...x, id: made!.id } : x)));
        }
      }
    } catch (e) {
      setBusy(false);
      return setError(plainError(e, "Couldn't save"));
    }
    await next();
  }
  const picked = rows.filter((r) => r.on).length;
  return (
    <Page {...page} error={error || (bad ? (bad.need === "name" ? "Name required" : "Price required") : "")} stage={<Figure name="parcels" answer={{ level: picked }} look={known.kit} />}
      foot={<><Button type="submit" form={FORM} busy={busy}>{picked ? "Continue" : "Skip"} <ArrowRight size={14} /></Button><Back onClick={back} /></>}>
      <form id={FORM} onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-2">
        <ul ref={list} className="divide-y divide-line-light">
          {rows.map((r) => (
            <li key={r.key} data-row={r.key} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 py-2">
              <span className="flex min-w-0 flex-1 basis-52 items-center gap-2.5">
                <Checkbox checked={r.on} label={r.name || "New service"} onChange={(on) => { set(r.key, { on }); if (on && !r.price) focus(r.key, "Price"); }} />
                <Input aria-label="Service name" className={r.on ? "" : "!bg-transparent !shadow-none"} aria-invalid={(bad?.key === r.key && bad.need === "name") || undefined} maxLength={200} value={r.name} onChange={(e) => set(r.key, { name: e.target.value, on: true })} />
              </span>
              {r.on ? (
                <span className="flex items-center gap-2 max-sm:w-full max-sm:pl-6.5">
                  <Select<Every> className={`${inputClass} !w-28`} ariaLabel="Billing" value={r.every} onChange={(every) => set(r.key, { every })} options={EVERIES.map((value) => ({ value, label: EVERY_LABEL[value] }))} />
                  <span className={`w-28 rounded-md ${bad?.key === r.key && bad.need === "price" ? "shadow-error" : ""}`}><MoneyInput label="Price" currency={known.currency} value={r.price} onChange={(price) => set(r.key, { price })} /></span>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <Button variant="plain" onClick={add}>
          <Plus size={14} /> Add service
        </Button>
      </form>
    </Page>
  );
}

// Payments ---------------------------------------------------------------------------------------------------------------------

function PaymentsStep({ sb, known, session, next, back, page }: StepProps) {
  const s = useStripeAccount({ sb, id: known.id, token: session.access_token, owner: true });
  const on = !!s.account?.charges_enabled, sent = !!s.account?.details_submitted, able = canTakePayments(known.country);
  const onward = <Button variant={on || sent ? "primary" : "ghost"} onClick={() => void next()}>{on || sent ? "Continue" : "Skip"} <ArrowRight size={14} /></Button>;
  return (
    <Page {...page} error={s.error || s.rec.error} stage={<Figure name="months" answer={{ level: on ? 1 : 0 }} look={known.kit} />}
      foot={
        <>
          {on || sent || !able ? null : (
            <Button busy={s.busy || !s.rec.data} onClick={() => void s.connect()}>
              <LinkIcon size={14} /> {s.account ? "Continue setup" : "Connect Stripe"}
            </Button>
          )}
          {onward}
          <Back onClick={back} />
        </>
      }>
      <div className="space-y-0.5">
        <Property icon={<CircleDashed />} label="Stripe account">
          <span className="flex flex-wrap items-center gap-2 px-2">
            <Badge tone={able || on ? s.tone : "gray"}>{able || on ? s.status : "Not available"}</Badge>
            {sent && !on ? (
              <Button variant="plain" busy={s.busy} onClick={() => void s.check()}>
                <Refresh size={14} /> Refresh status
              </Button>
            ) : null}
          </span>
        </Property>
      </div>
      <Notice message={on ? "" : noPayments(known.country)} />
    </Page>
  );
}

// Meetings ---------------------------------------------------------------------------------------------------------------------

const clock = (m: number) => fmtParts(new Date(2026, 0, 1, 0, m), { hour: "numeric", minute: "2-digit" });
const dayName = (d: number, weekday: "short" | "long") => fmtParts(new Date(2026, 1, 1 + d), { weekday });
const half = (from: number, to: number) => Array.from({ length: (to - from) / 30 + 1 }, (_, i) => from + i * 30).map((m) => ({ value: m, label: clock(m) }));

function AvailabilityStep(props: StepProps) {
  const { sb, known, session, page } = props;
  const kept = useLoad(async () => {
    must(await sb.rpc("meetings_setup", { p_ws: known.id }));
    const [hours, types] = await Promise.all([
      sb.from("hours").select("week, timezone").eq("workspace_id", known.id).eq("user_id", session.user.id).single(),
      sb.from("meeting_types").select("slug").eq("workspace_id", known.id).eq("owner_id", session.user.id).order("created_at").limit(1),
    ]);
    return { ...(must(hours) as { week: Stretch[][]; timezone: string }), slug: (must(types) as { slug: string }[])[0]?.slug ?? null };
  }, `${known.id}:setup-hours`);
  if (!kept.data) return <Page {...page} error={kept.error} foot={null} stage={<Figure name="week" answer={{ values: [] }} look={known.kit} />}><Loading /></Page>;
  return <WeekHours {...props} saved={kept.data} />;
}

function WeekHours({ sb, known, session, next, back, page, saved }: StepProps & { saved: { week: Stretch[][]; timezone: string; slug: string | null } }) {
  const open = saved.week.flat();
  // One stretch for every open day is what this step can show. Other hours are left as they are, for the full page.
  const plain = open.every((r, _, all) => r[0] === all[0]![0] && r[1] === all[0]![1]) && saved.week.every((d) => d.length < 2);
  const [days, setDays] = useState(() => saved.week.map((d) => d.length > 0));
  const [from, setFrom] = useState(open.length ? Math.min(...open.map((r) => r[0])) : 540);
  const [to, setTo] = useState(open.length ? Math.max(...open.map((r) => r[1])) : 1020);
  const [timezone, setTimezone] = useState(saved.timezone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const order = Array.from({ length: 7 }, (_, i) => (i + firstDayOfWeek()) % 7);
  async function save() {
    if (busy) return;
    setBusy(true);
    // Only what was changed here is saved.
    const week: Stretch[][] = plain ? days.map((on) => (on ? [[from, to]] : [])) : saved.week;
    const part = { ...(JSON.stringify(week) === JSON.stringify(saved.week) ? {} : { week }), ...(timezone === saved.timezone ? {} : { timezone }) };
    const { error: failed } = await sb.from("hours").update({ ...part, saved_at: new Date().toISOString() }).eq("workspace_id", known.id).eq("user_id", session.user.id).select("user_id").single();
    if (!failed) return next();
    setBusy(false);
    setError(plainError(failed.message, "Couldn't save"));
  }
  const link = saved.slug ? `${window.location.origin}/book/${saved.slug}` : null;
  return (
    <Page {...page} error={error} stage={<Figure name="week" answer={{ values: order.map((d) => (plain ? (days[d] ? (to - from) / 60 : 0) : saved.week[d]!.reduce((n, r) => n + (r[1] - r[0]) / 60, 0))) }} look={known.kit} />}
      foot={<><Button type="submit" form={FORM} busy={busy}>Continue <ArrowRight size={14} /></Button><Back onClick={back} /></>}>
      <form id={FORM} onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-4">
        {plain ? (<>
        <Field icon={<Calendar />} label="Days">
          <div role="group" aria-label="Days" className="grid grid-cols-7 gap-1.5">
            {order.map((d) => (
              <button key={d} type="button" aria-pressed={days[d]} aria-label={dayName(d, "long")} onClick={() => setDays(days.map((x, i) => (i === d ? !x : x)))} className={`min-h-9 rounded-md text-[13px] transition-[background-color,box-shadow,color,transform] duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.97] ${days[d] ? "bg-solid font-medium text-inverted" : "text-muted shadow-input hover:shadow-outline-hover"}`}>
                {dayName(d, "short")}
              </button>
            ))}
          </div>
        </Field>
        <Field icon={<Clock />} label="Hours">
          <div className="flex items-center gap-2">
            <Select className={`${inputClass} min-w-0 flex-1`} ariaLabel="Start" value={from} options={half(0, 1410)} onChange={(v) => { setFrom(v); if (to <= v) setTo(Math.min(1440, v + 60)); }} />
            <span className="text-muted">to</span>
            <Select className={`${inputClass} min-w-0 flex-1`} ariaLabel="End" value={to} options={half(from + 30, 1440)} onChange={setTo} />
          </div>
        </Field>
        </>) : (
          <Field icon={<Clock />} label="Hours">
            <ul className="space-y-1">
              {order.filter((d) => saved.week[d]!.length).map((d) => (
                <li key={d} className="flex flex-wrap gap-x-3">
                  <span className="w-24">{dayName(d, "long")}</span>
                  <span className="min-w-0 text-muted tabular-nums">{saved.week[d]!.map((r) => `${clock(r[0])} to ${clock(r[1])}`).join(", ")}</span>
                </li>
              ))}
            </ul>
            <Link href="/meetings/availability" target="_blank" className="mt-2 inline-block text-brand hover:underline">Change hours</Link>
          </Field>
        )}
        <Field icon={<Globe />} label="Time zone">
          <Select className={inputClass} ariaLabel="Time zone" value={timezone} onChange={setTimezone} options={[...new Set([timezone, ...Intl.supportedValuesOf("timeZone")])].map((z) => ({ value: z, label: z.replaceAll("_", " ") }))} />
        </Field>
        {link ? (
          <Field icon={<LinkIcon />} label="Booking link">
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1 wrap-anywhere">{link.replace(/^https?:\/\//, "")}</span>
              <CopyButton text={link} label="Copy booking link" />
            </div>
          </Field>
        ) : null}
      </form>
    </Page>
  );
}

// The team ---------------------------------------------------------------------------------------------------------------------

function TeamStep({ sb, known, session, next, back, page }: StepProps) {
  const emailed = useMail();
  const own = session.user.email ?? "";
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [links, setLinks] = useState<Record<string, string>>({});
  const waiting = useLoad(async () => (must(await sb.rpc("team", { p_ws: known.id })) as { email: string; pending: boolean }[]).filter((m) => m.email !== own), `${known.id}:setup-team`);
  const people = waiting.data ?? [];
  const { good, bad } = parseEmails(text, own);
  const fresh = good.filter((e) => !people.some((p) => p.email === e));
  async function save() {
    if (busy) return;
    if (!text.trim()) return next();
    if (bad.length) return setError(`${bad[0]} is not an email address`);
    setBusy(true);
    const left: string[] = [];
    let why = "";
    for (const email of good) {
      const { data, error: failed } = await sb.rpc("invite_create", { p_ws: known.id, p_email: email, p_role: "member" });
      if (failed) {
        left.push(email);
        why = plainError(failed.message, "Couldn't create the invitation");
      } else if (data) setLinks((l) => ({ ...l, [email]: `${window.location.origin}/invite/${data as string}` }));
    }
    setBusy(false);
    waiting.reload();
    setText(left.join(", "));
    setError(why);
  }
  return (
    <Page {...page} error={error || waiting.error} stage={<Figure name="table" answer={{ level: 1 + people.length + fresh.length }} look={known.kit} />}
      foot={
        <>
          <Button type="submit" form={FORM} busy={busy}>
            {text.trim() ? <><Mail size={14} /> {emailed ? "Send invitations" : "Create invitations"}</> : <>{people.length ? "Continue" : "Skip"} <ArrowRight size={14} /></>}
          </Button>
          <Back onClick={back} />
        </>
      }>
      <form id={FORM} onSubmit={(e) => { e.preventDefault(); void save(); }} className="space-y-4">
        <Field icon={<Users />} label="Email addresses">
          <TextArea aria-label="Email addresses" autoFocus rows={3} autoCapitalize="none" spellCheck={false} placeholder="sam@youragency.com, lee@youragency.com" value={text} onChange={(e) => { setText(e.target.value); setError(""); }} />
        </Field>
        <ul className="divide-y divide-line-light">
          {[{ email: own, pending: false }, ...people].map((m) => (
            <li key={m.email} className="flex min-h-11 flex-wrap items-center gap-3 py-1.5">
              <Avatar label={m.email} size={24} />
              <span className="min-w-0 flex-1 wrap-anywhere">{m.email}</span>
              <Badge tone={m.pending ? "amber" : "gray"}>{m.pending ? "Invited" : m.email === own ? "Owner" : "Member"}</Badge>
              {links[m.email] ? <CopyButton text={links[m.email]!} label="Copy invitation link" /> : null}
            </li>
          ))}
        </ul>
      </form>
    </Page>
  );
}
