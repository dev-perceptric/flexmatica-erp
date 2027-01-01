"use client";

import { useState } from "react";
import { useBooksReady, useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { loadAttrs, type FieldAttr } from "../FieldColumns";
import { FieldIcon } from "../FieldIcon";
import { Blocks, Building, Calculator, Check, CircleDashed, Clock, Coins, CreditCard, Folder, Globe, LinkIcon, MessageCircle, Package, Palette, Plus, Settings, Shapes, ShieldCheck, Signature, Tag, Trash, User, UserPlus, Users } from "../Icons";
import type { RecordKind, TeamRow } from "../Records";
import { Select, selectField } from "../Select";
import { Sheet } from "../Sheet";
import { Avatar, Badge, Button, CopyButton, ErrorNote, Field, IconButton, Input, Loading, must, Page, Property, quiet, Section, Segmented, Soft, TAB_BAR, TabNav, useAddressTab, useApp, useLoad, type Role } from "../ui";
import { notify } from "../Undo";
import { FIELD_CHOICES, NewField } from "./NewField";
import { SignatureSection } from "./AgencySigner";
import { InvoiceDetails } from "./InvoiceDetails";
import { LeaveTeam } from "./meetingBits";
import { AccountSection } from "./SettingsAccount";
import { AccountingConnection } from "./SettingsAccounting";
import { ControlsSection } from "./SettingsControls";
import { Integrations } from "./SettingsIntegrations";
import { BrandSection } from "./SettingsBrand";
import { Roles, type RoleRow } from "./SettingsRoles";
import { ProjectsSection } from "./SettingsProjects";
import { QuoteSettings, Services } from "./SettingsQuotes";
import { ConnectedAssistants } from "./Connect";
import { PlanSection } from "./SettingsPlan";
import { StripeAccount } from "./SettingsStripe";
import { COUNTRIES, noPayments } from "@/lib/countries";
import { CURRENCIES } from "@/lib/setup";
import { plainError, withRetry } from "@/lib/retry";

const ROLES: { value: Role; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
];
const KINDS: { value: RecordKind; label: string }[] = [
  { value: "company", label: "Clients" },
  { value: "person", label: "People" },
  { value: "deal", label: "Deals" },
];
/** Runs a change and shows one short line with Retry when it still fails after trying again. */
async function change(run: () => PromiseLike<{ error: { message: string } | null }>, after: () => void) {
  const { error } = await withRetry(run);
  if (error) notify(plainError(error.message, "Couldn't save"), { label: "Retry", run: () => void change(run, after) });
  else after();
}

/** In the order an agency sets itself up, in four groups. */
const SECTIONS = [
  { group: "General", value: "agency", label: "Agency", icon: <Building /> },
  { group: "General", value: "brand", label: "Brand", icon: <Palette /> },
  { group: "General", value: "signature", label: "Signature", icon: <Signature /> },
  { group: "General", value: "team", label: "Team", icon: <Users /> },
  { group: "General", value: "controls", label: "Controls", icon: <ShieldCheck /> },
  { group: "General", value: "plan", label: "Plan", icon: <Coins /> },
  { group: "General", value: "account", label: "Your account", icon: <User /> },
  { group: "Money", value: "payments", label: "Payments", icon: <CreditCard /> },
  { group: "Money", value: "accounting", label: "Accounting", icon: <Calculator /> },
  { group: "Money", value: "services", label: "Services", icon: <Package /> },
  { group: "Work", value: "projects", label: "Projects", icon: <Folder /> },
  { group: "Work", value: "fields", label: "Custom fields", icon: <Shapes /> },
  { group: "Connections", value: "integrations", label: "Integrations", icon: <Blocks /> },
  { group: "Connections", value: "chatgpt", label: "ChatGPT and Claude", icon: <MessageCircle /> },
] as const;
type Part = (typeof SECTIONS)[number]["value"];
/** What a member can open. The rest is for owners and admins. */
const OPEN: readonly Part[] = ["team", "account", "chatgpt"];

/** One part at a time, each with its own address. The list is beside it, and a line of tabs above it on a phone. */
export function SettingsScreen({ asked }: { asked?: string }) {
  const { ws, plan } = useApp();
  const books = useBooksReady().length > 0;
  const sections = SECTIONS.filter((s) => (ws.role === "member" ? OPEN.includes(s.value) : (s.value !== "accounting" || books) && (s.value !== "plan" || !!plan || asked === "plan")));
  const [part, setPart] = useAddressTab<Part>("/settings", sections.map((s) => s.value), sections[0]!.value, asked);
  return (
    <Page icon={<Settings size={14} />} title="Settings" flush>
      <div className="md:flex md:min-h-full">
        <div className={`border-b border-line md:hidden ${TAB_BAR}`}>
          <TabNav look="line" label="Settings" value={part} onChange={setPart} tabs={sections.map(({ value, label, icon }) => ({ value, label, icon }))} />
        </div>
        <nav aria-label="Settings" className="hidden w-60 shrink-0 border-r border-line py-4 pr-3 pl-[calc(var(--gutter)-8px)] md:block">
          {[...new Set(sections.map((s) => s.group))].map((g) => (
          <div key={g} className="mb-4">
          <p className="label-mono px-2 pb-1">{g}</p>
          <ul className="space-y-px">
            {sections.filter((s) => s.group === g).map((s) => (
              <li key={s.value}>
                <button type="button" aria-current={part === s.value ? "page" : undefined} onClick={() => setPart(s.value)} className={`relative flex min-h-8 w-full items-center gap-2 px-2 text-left before:absolute before:inset-y-0 before:left-0 before:w-[3px] transition-colors duration-[var(--duration-fast)] [&_svg]:size-4 ${part === s.value ? "bg-hover font-medium text-ink before:bg-signal [&_svg]:text-ink" : "text-muted hover:bg-hover hover:text-ink [&_svg]:text-faint"}`}>
                  {s.icon} {s.label}
                </button>
              </li>
            ))}
          </ul>
          </div>
          ))}
        </nav>
        <div key={part} className="min-w-0 flex-1 px-(--gutter) py-5 md:px-8">
          <div className="w-full max-w-[720px] space-y-10">
            {part === "agency" ? <><Agency /><InvoiceDetails /></> : null}
            {part === "brand" ? <BrandSection /> : null}
            {part === "signature" ? <SignatureSection /> : null}
            {part === "plan" ? <PlanSection /> : null}
            {part === "payments" ? <StripeAccount /> : null}
            {part === "accounting" ? <AccountingConnection /> : null}
            {part === "services" ? <><Services /><QuoteSettings /></> : null}
            {part === "projects" ? <ProjectsSection /> : null}
            {part === "team" ? <Team /> : null}
            {part === "account" ? <AccountSection /> : null}
            {part === "controls" ? <ControlsSection /> : null}
            {part === "integrations" ? <Integrations /> : null}
            {part === "chatgpt" ? <ConnectedAssistants /> : null}
            {part === "fields" ? <Fields /> : null}
          </div>
        </div>
      </div>
    </Page>
  );
}

function Agency() {
  const { sb, ws } = useApp();
  const [name, setName] = useState(ws.name);
  const [currency, setCurrency] = useState(ws.currency);
  const [timezone, setTimezone] = useState(ws.timezone);
  const [country, setCountry] = useState(ws.country ?? "");
  const [busy, setBusy] = useState(false);
  const zones = Intl.supportedValuesOf("timeZone");
  const same = name.trim() === ws.name && currency === ws.currency && timezone === ws.timezone && country === (ws.country ?? "");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    if (currency !== ws.currency) {
      // Saved prices keep their number, so someone has to look at them: 1,500 in one currency isn't worth 1,500 in another.
      const [services, drafts] = await Promise.all([
        sb.from("services").select("id", { count: "exact", head: true }).eq("workspace_id", ws.id).gt("price", 0),
        sb.from("quotes").select("id", { count: "exact", head: true }).eq("workspace_id", ws.id).eq("status", "draft"),
      ]);
      const some = (n: number | null, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
      const has = [...some(services.count, "service"), ...some(drafts.count, "draft quote")].join(" and ");
      if (!(await askConfirm(`Change currency to ${currency}?`, { body: `${has ? `Prices on ${has} keep their amount and become ${currency}. ` : ""}Sent quotes and current client billing stay in their own currency. Please review your prices.`, ok: `Change to ${currency}` }))) return setBusy(false);
    }
    // The whole app shows the name, the currency and the time zone, so it starts again with the new ones.
    await change(() => sb.from("workspaces").update({ name: name.trim(), currency, timezone, country: country || null }).eq("id", ws.id), () => window.location.reload());
    setBusy(false);
  }
  return (
    <Section icon={<Building />} label="Agency">
      <form onSubmit={save} className="mt-1 space-y-0.5">
        <Property icon={<Tag />} label="Name">
          <input aria-label="Name" required maxLength={120} className={quiet} value={name} onChange={(e) => setName(e.target.value)} />
        </Property>
        <Property icon={<Globe />} label="Country" error={noPayments(country)}>
          <Select className={quiet} ariaLabel="Country" value={country} onChange={setCountry} options={COUNTRIES} />
        </Property>
        <Property icon={<Coins />} label="Currency">
          <Select className={quiet} ariaLabel="Currency" value={currency} onChange={setCurrency} options={[...new Set([ws.currency, ...CURRENCIES])].map((c) => ({ value: c, label: c }))} />
        </Property>
        <Property icon={<Clock />} label="Time zone">
          <Select className={quiet} ariaLabel="Time zone" value={timezone} onChange={setTimezone} options={[...new Set([ws.timezone, ...zones])].map((z) => ({ value: z, label: z.replaceAll("_", " ") }))} />
        </Property>
        {same ? null : (
          <div className="flex justify-end pt-2">
            <Button type="submit" busy={busy}>
              <Check size={14} /> Save changes
            </Button>
          </div>
        )}
      </form>
    </Section>
  );
}

function Team() {
  const { sb, ws, session } = useApp();
  const team = useLoad(async () => must(await sb.rpc("team", { p_ws: ws.id })) as TeamRow[], `${ws.id}:team-rows`);
  // A role of the agency's own is written as its id, so one list holds them all.
  const own = useLoad(async () => {
    const [roles, on, asked] = await Promise.all([sb.from("roles").select("id, name, can").eq("workspace_id", ws.id).order("name"), sb.from("workspace_members").select("user_id, role_id").eq("workspace_id", ws.id), sb.from("invites").select("id, role_id").eq("workspace_id", ws.id).is("accepted_at", null)]);
    return { roles: must(roles) as RoleRow[], of: new Map([...(must(on) as { user_id: string; role_id: string | null }[]).map((m) => [m.user_id, m.role_id] as const), ...(must(asked) as { id: string; role_id: string | null }[]).map((i) => [i.id, i.role_id] as const)]) };
  }, `${ws.id}:roles`);
  // Whose address refuses our emails. Only owners and admins get an answer.
  const lost = useLoad(async () => new Map((must(await sb.rpc("team_unreached", { p_ws: ws.id })) as { email: string; state: string }[]).map((x) => [x.email, x.state])), `${ws.id}:unreached`);
  const mine = own.data?.roles.map((r) => ({ value: r.id, label: r.name })) ?? [];
  const held = (m: TeamRow) => own.data?.of.get((m.pending ? m.invite_id : m.user_id) ?? "") ?? m.role;
  const reload = () => { team.reload(); own.reload(); lost.reload(); };
  async function giveRole(m: TeamRow, to: string) {
    const builtIn = ROLES.some((r) => r.value === to);
    if (m.role !== "member" || (builtIn && to !== "member")) {
      const { error } = await sb.rpc("member_set_role", { p_ws: ws.id, p_user: m.user_id, p_role: builtIn ? to : "member" });
      if (error || builtIn) return { error };
    }
    return sb.rpc("member_role", { p_ws: ws.id, p_user: m.user_id, p_role: builtIn ? null : to });
  }
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("member");
  const emailed = useMail();
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const owner = ws.role === "owner";
  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const { data, error: failed } = ROLES.some((r) => r.value === role) ? await sb.rpc("invite_create", { p_ws: ws.id, p_email: email, p_role: role }) : await sb.rpc("invite_as", { p_ws: ws.id, p_email: email, p_role: role });
    setBusy(false);
    if (failed) return setError(plainError(failed.message, "Couldn't create the invitation"));
    // No link: someone invited twice in a day keeps the one in their inbox, and nobody else knows it.
    setLink(data ? `${window.location.origin}/invite/${data as string}` : "");
    if (emailed) notify(data ? `Invitation sent to ${email.trim()}` : "They already got an email today, and its link works for this invitation");
    setEmail("");
    reload();
  }
  const [going, setGoing] = useState<TeamRow | null>(null);
  async function remove(m: TeamRow) {
    if (!m.pending) return setGoing(m);
    if (!(await askConfirm(`Cancel the invitation for ${m.email}?`, { ok: "Cancel invitation", danger: true }))) return;
    await change(() => sb.from("invites").delete().eq("id", m.invite_id!), team.reload);
  }
  return (
    <>
    <Section icon={<Users />} label="Team" count={team.data?.length}>
      {team.error ? <ErrorNote message={team.error} /> : null}
      {!team.data ? <Loading /> : null}
      {team.data ? (
        <Sheet
          label="Team"
          min={440}
          cols={[{ label: "Member", icon: <User /> }, { label: "Status", icon: <CircleDashed />, width: 112 }, { label: "Role", icon: <Tag />, width: 132 }, { label: "Actions", hideLabel: true, width: 48 }]}
          rows={team.data.map((m) => ({
            key: m.invite_id ?? m.user_id ?? m.email,
            cells: [
              <span key="e" className="flex items-center gap-2">
                <Avatar label={m.email} size={20} />
                <span className="min-w-0 font-medium wrap-anywhere"><Soft text={m.email} /></span>
              </span>,
              lost.data?.has(m.email.toLowerCase()) ? <span key="s" title={lost.data.get(m.email.toLowerCase()) === "spam" ? "Marked our emails as spam" : m.pending ? "The invitation didn't arrive" : "This address refuses our emails"}><Badge tone="red">Not delivered</Badge></span> : <Badge key="s" tone={m.pending ? "amber" : "green"}>{m.pending ? "Invited" : "Active"}</Badge>,
              !m.pending && (owner || (ws.role === "admin" && m.role === "member" && mine.length > 0)) ? <Select key="r" className="w-full" ariaLabel={`Role for ${m.email}`} value={held(m)} onChange={(r) => void change(() => giveRole(m, r), () => (m.user_id === session.user.id ? window.location.reload() : reload()))} options={[...(owner ? ROLES : ROLES.filter((r) => r.value === "member")), ...mine]} /> : mine.find((r) => r.value === held(m))?.label ?? ROLES.find((r) => r.value === m.role)?.label,
              (m.pending ? ws.role !== "member" : owner || m.user_id === session.user.id) ? (
                <IconButton key="x" label={m.pending ? "Cancel invitation" : m.user_id === session.user.id ? "Leave" : "Remove"} align="end" className="size-6 hover:!text-danger" onClick={() => void remove(m)}>
                  <Trash size={13} />
                </IconButton>
              ) : null,
            ],
          }))}
        />
      ) : null}
      {ws.role === "admin" ? <p className="pt-2 text-[12px] text-muted">Only an owner can remove people or change who is an admin.</p> : null}
      {ws.role === "member" ? null : (
        <form onSubmit={invite} className="space-y-3 pt-3">
          <div className="flex flex-wrap gap-2">
            <Input type="email" required className="min-w-48 flex-1" aria-label="Email address" placeholder="Email address" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Select className={`${selectField} !w-36`} ariaLabel="Role" value={role} onChange={setRole} options={[...ROLES.filter((r) => r.value !== "owner"), ...mine]} />
            <Button type="submit" busy={busy}>
              <UserPlus size={14} /> Invite
            </Button>
          </div>
          {error ? <ErrorNote message={error} /> : null}
          {link ? (
            <Field icon={<LinkIcon />} label="Invitation link, valid for 14 days" aside={<CopyButton text={link} label="Copy link" />}>
              <p className="text-[12px] wrap-anywhere text-muted select-all">{link}</p>
            </Field>
          ) : null}
        </form>
      )}
    </Section>
    {going ? <LeaveTeam user={going.user_id!} email={going.email} onClose={() => setGoing(null)} onDone={() => { if (going.user_id === session.user.id) return window.location.reload(); setGoing(null); reload(); }} /> : null}
    {ws.role !== "member" && own.data ? <Roles roles={own.data.roles} onChanged={reload} /> : null}
    </>
  );
}

function Fields() {
  const { sb, ws } = useApp();
  const [kind, setKind] = useState<RecordKind>("company");
  const [adding, setAdding] = useState(false);
  const list = useLoad(() => loadAttrs(sb, ws.id, kind, true), `${ws.id}:all-attrs:${kind}`);
  async function remove(a: FieldAttr) {
    if (!(await askConfirm(`Delete “${a.label}”?`, { body: "Its values will be hidden on every record.", ok: "Delete", danger: true }))) return;
    await change(() => sb.from("attributes").delete().eq("id", a.id!), list.reload);
  }
  return (
    <Section
      icon={<Shapes />}
      label="Custom fields"
      actions={
        <>
          <Segmented value={kind} onChange={setKind} options={KINDS} />
          <Button variant="plain" onClick={() => setAdding(true)}>
            <Plus size={14} /> New field
          </Button>
        </>
      }
    >
      {list.error ? <ErrorNote message={list.error} /> : null}
      {list.data ? (
        <Sheet
          label="Custom fields"
          min={440}
          cols={[{ label: "Field", icon: <Shapes /> }, { label: "Type", icon: <Tag />, width: 180 }, { label: "Actions", hideLabel: true, width: 48 }]}
          rows={list.data.map((a) => ({
            key: a.id ?? a.key,
            cells: [
              <span key="n" className="flex items-center gap-2 font-medium">
                <FieldIcon name={a.key} own={a.icon} type={a.type} size={14} /> <span className="min-w-0 wrap-anywhere">{a.label}</span>
              </span>,
              FIELD_CHOICES.find((t) => t.value === a.type)?.label ?? a.type,
              <IconButton key="x" label={`Delete ${a.label}`} align="end" className="size-6 hover:!text-danger" onClick={() => void remove(a)}>
                <Trash size={13} />
              </IconButton>,
            ],
          }))}
        />
      ) : list.error ? null : (
        <Loading />
      )}
      {adding ? <NewField kind={kind} fields={list.data ?? []} onClose={() => setAdding(false)} onMade={() => { setAdding(false); list.reload(); }} /> : null}
    </Section>
  );
}
