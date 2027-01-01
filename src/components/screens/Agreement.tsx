"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Branded } from "../Branded";
import { ContractView } from "../ContractView";
import { ContractWriter } from "../ContractWriter";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { FieldPlacer } from "../FieldPlacer";
import { Bell, Building, CalendarClock, CircleAlert, Copy, Download, ExternalLink, Eye, FileIcon, History, LinkIcon, Mail, Message, MoreHorizontal, Pencil, ScrollText, Send, Signature, Trash, Upload, X } from "../Icons";
import { saveFile } from "../QuotePaper";
import { Menu } from "../RecordBits";
import type { RecordName } from "../Records";
import { Select } from "../Select";
import { Badge, Button, Empty, ErrorNote, Field, Loading, Page, Property, quiet, Section, Segmented, useApp, useLoad, type Workspace } from "../ui";
import { notify } from "../Undo";
import { readBrand, type Look } from "@/lib/brand";
import { contractBlocked, contractDoubts, NO_SIGNER, type Contract, type PageSize, type Placed, type Second, type Signer } from "@/lib/contracts/place";
import { uploadContract } from "@/lib/contracts/upload";
import { ALONE, fillWords, long, quoteWord, type Values } from "@/lib/contracts/words";
import { fmtDay } from "@/lib/format";
import { plainError } from "@/lib/retry";
import { statusOf, todayIn, type Saved, type Status } from "@/lib/quotes";
import { AgencySigner, settle } from "./AgencySigner";
import { attempt, copyLink, makeQuote, NewQuote, STATUS, type Marks, type Signature as Sign } from "./quoteBits";
import { AddressNote, CARE, ChangeSecond, Facts, LinkDialog, shownAs, SignatureParts, withdrawnSteps, type Care } from "./sentBits";
import { ExpiryRow, Signatories, type Person } from "./Signatories";
import { TwoSides } from "./TemplateEditors";
import { SaveState, useDraft, usePeople } from "./useDraft";

// A contract without a quote, like an agreement before the work is priced (docs/logic.md, section 24).

type Signed = Sign & Marks;
type Email = { kind: string; to_email: string; state: "waiting" | "sent" | "skipped" | "failed" | "bounced" | "spam"; created_at: string; sent_at: string | null };
type Full = Care & {
  id: string;
  company_id: string;
  contact_id: string | null;
  second_id: string | null;
  name: string;
  body: string;
  file_id: string | null;
  pages: PageSize[];
  fields: Placed[];
  status: Saved;
  version: number;
  token: string;
  token2: string;
  expires_on: string | null;
  sent: { sha?: string; signer?: Signer } | null;
  sign1: Signed | null;
  sign2: Signed | null;
  sent_at: string | null;
  viewed_at: string | null;
  signed_at: string | null;
  declined_at: string | null;
  decline_reason: string | null;
  created_at: string;
  updated_at: string;
  companies: { id: string; name: string; contacts: Person[] };
  emails: Email[];
};
const AGREEMENT = `${CARE}, id, company_id, contact_id, second_id, name, body, file_id, pages, fields, status, version, token, token2, expires_on, sent, sign1, sign2, sent_at, viewed_at, signed_at, declined_at, decline_reason, created_at, updated_at, companies(id, name, contacts!contacts_company_fkey(id, name, email)), emails(kind, to_email, state, created_at, sent_at)`;
type Loaded = { a: Full | null; logo: string | null; look: Look | null; signer: Signer | null };

export const agreementLink = (token: string) => `${window.location.origin}/s/${token}`;
/** Where one stands. Nothing is paid here, so signed is the end of it. */
export const agreementStatus = (a: { status: Saved; expires_on: string | null; half?: unknown }, today: string): Status => (a.status === "signed" ? "signed" : statusOf({ ...a, paid_at: null }, today));

// Making one -------------------------------------------------------------------------------------------------------------

type Source = Pick<Contract, "name" | "body" | "file_id" | "pages" | "fields">;
const BLANK: Source = { name: "Contract", body: "", file_id: null, pages: [], fields: [] };

async function makeAgreement(sb: SupabaseClient, ws: Workspace, companyId: string, { name, body, file_id, pages, fields }: Source, people?: { contact_id: string | null; second_id: string | null }) {
  const first = people ? null : (await sb.from("contacts").select("id").eq("workspace_id", ws.id).eq("company_id", companyId).not("email", "is", null).order("created_at").limit(1)).data?.[0];
  const made = await attempt(() => sb.from("agreements").insert({ workspace_id: ws.id, company_id: companyId, contact_id: first?.id ?? null, ...people, name, body, file_id, pages, fields }).select("id").single(), "Couldn't create the contract");
  return made ? (made.data as { id: string }).id : null;
}

/** Asks who it's for and what's in it: a template, a PDF or an empty page. Or it goes with a new quote. */
export function NewContract({ client, onClose }: { client?: RecordName; onClose: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [as, setAs] = useState<"alone" | "quote">("alone");
  const [picked, setPicked] = useState<string | null>(null);
  const [pdf, setPdf] = useState<Source | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const list = useLoad(async () => {
    const { data, error } = await sb.from("contracts").select("id, name, body, file_id, pages, fields, is_default").eq("workspace_id", ws.id).order("created_at");
    if (error) throw new Error(error.message);
    return data as unknown as Contract[];
  }, `${ws.id}:contract-sources`);
  // One with a quote's prices in it can't go without a quote.
  const fit = (list.data ?? []).filter((k) => !k.fields.some((f) => f.who === "quote") && (k.file_id || !quoteWord(k.body)));
  const value = picked ?? (pdf ? "pdf" : (fit[0]?.id ?? "blank"));
  async function upload(f: File | undefined) {
    if (!f || busy) return;
    setBusy(true);
    try {
      setPdf({ ...BLANK, ...(await uploadContract(sb, ws, f)) });
      setPicked("pdf");
    } catch (e) {
      notify(plainError(e instanceof Error ? e.message : "", "Upload failed"));
    }
    setBusy(false);
  }
  return (
    <NewQuote
      noun="contract"
      start={client}
      make={(_sb, _ws, companyId) => (as === "quote" ? makeQuote(sb, ws, companyId) : makeAgreement(sb, ws, companyId, value === "pdf" && pdf ? pdf : (fit.find((k) => k.id === value) ?? BLANK)))}
      onClose={onClose}
      onMade={(id) => router.push(as === "quote" ? `/quotes/${id}?part=contract` : `/contracts/sign/${id}`)}
    >
      <Field icon={<FileIcon />} label="Type">
        <Segmented value={as} onChange={setAs} options={[{ value: "alone", label: "Contract only", icon: <ScrollText size={14} /> }, { value: "quote", label: "With a quote", icon: <FileIcon size={14} /> }]} />
      </Field>
      {as === "alone" ? (
        <Field
          icon={<ScrollText />}
          label="Document"
          aside={
            ws.role === "member" ? undefined : (
              <button type="button" disabled={busy} className="flex items-center gap-1 text-[12px] text-muted hover:text-ink" onClick={() => file.current?.click()}>
                <Upload size={12} /> {busy ? "Uploading" : "Upload PDF"}
              </button>
            )
          }
        >
          <Select
            className="w-full"
            ariaLabel="Document"
            value={value}
            onChange={setPicked}
            options={[...(pdf ? [{ value: "pdf", label: pdf.name, hint: "PDF" }] : []), ...fit.map((k) => ({ value: k.id, label: k.name, hint: k.file_id ? "PDF" : "Template" })), { value: "blank", label: "Blank document" }]}
          />
          <input ref={file} type="file" accept="application/pdf,.pdf" aria-label="Contract PDF" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        </Field>
      ) : null}
    </NewQuote>
  );
}

// One of them ------------------------------------------------------------------------------------------------------------

export function AgreementScreen({ id }: { id: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  // Kept here, because the draft's own screen goes away as soon as a refresh sees it as sent.
  const [sent, setSent] = useState<{ name: string; token: string; person?: Person } | null>(null);
  const rec = useLoad(
    async (): Promise<Loaded> => {
      const [a, w] = await Promise.all([sb.from("agreements").select(AGREEMENT).eq("id", id).eq("workspace_id", ws.id).maybeSingle(), sb.from("workspaces").select("logo, brand, signer").eq("id", ws.id).single()]);
      const error = a.error ?? w.error;
      if (error) throw new Error(error.message);
      return { a: a.data as unknown as Full | null, logo: w.data!.logo, look: Object.keys(w.data!.brand as object).length ? readBrand(w.data!.brand) : null, signer: w.data!.signer as Signer | null };
    },
    `agreement:${id}`,
    `scr:${ws.id}:agreement:${id}`,
  );
  const back = { label: "Contracts", onClick: () => router.push("/contracts") };
  const { data } = rec;
  // A draft is written on what's saved now, not on the copy this tab remembers.
  const early = data?.a?.status === "draft" && !rec.fresh;
  if (!data?.a || early)
    return (
      <Page icon={<ScrollText size={14} />} title={data && !early ? "Contract not found" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : data && !early ? <Empty figure="query" title="Contract not found" action={<Button onClick={back.onClick}>All contracts</Button>} /> : <Loading shape="record" />}
      </Page>
    );
  const { a } = data;
  const shared = {
    a,
    data,
    back,
    reload: rec.reload,
    duplicate: async () => {
      const made = await makeAgreement(sb, ws, a.company_id, { ...a, name: `${a.name} copy`.slice(0, 200) }, { contact_id: a.contact_id, second_id: a.second_id });
      if (made) router.push(`/contracts/sign/${made}`);
    },
  };
  return (
    <>
      {a.status === "draft" ? (
        <Editor key={`${a.id}:${a.version}`} {...shared} onSaved={(next) => rec.set((d) => (d ? { ...d, a: { ...d.a!, ...next } } : d))} onSent={(name, person) => { setSent({ name, token: a.token, person }); rec.reload(); }} />
      ) : (
        <SentAgreement key={`${a.id}:${a.version}`} {...shared} />
      )}
      {sent ? <LinkDialog noun="contract" title={sent.name} link={agreementLink(sent.token)} person={sent.person} onClose={() => setSent(null)} /> : null}
    </>
  );
}

type Shared = { a: Full; data: Loaded; back: { label: string; onClick: () => void }; reload: () => void; duplicate: () => void };

/** The document as the client gets it. */
function useView(a: Full, data: Loaded, people: Person[], signer: Signer | null) {
  const { sb, ws } = useApp();
  const today = todayIn(ws.timezone);
  const draft = a.status === "draft";
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name;
  const values: Values = a.sign1?.values ?? { client: a.companies.name, signatory: (draft ? null : a.asked?.first?.name) ?? nameOf(a.contact_id) ?? "", agency: ws.name, date: long(today) };
  const load = async () => (a.file_id ? (((await sb.from("files").select("data").eq("id", a.file_id).single()).data?.data as string | undefined) ?? null) : null);
  const other = a.second_id || a.sign2 || (!draft && a.asked?.second);
  const second: Second | null = other ? { person: (draft ? null : a.asked?.second?.name) ?? nameOf(a.second_id), name: a.sign2?.name ?? null, on: a.sign2?.on, mark: a.sign2?.mark ?? null, initials: a.sign2?.initials ?? null } : null;
  const c = { name: a.name, ...(a.file_id ? { file: a.file_id, pages: a.pages, fields: a.fields } : {}), signer: draft ? (signer ? { ...signer, on: today } : undefined) : a.sent?.signer, values, filled: { ...a.sign1?.fields, ...a.sign2?.fields } };
  // Signed, it looks as it did that day. Its words have been fixed since it was sent.
  const as = shownAs(a.kept, { agency: ws.name, client: a.companies.name, logo: data.logo, look: data.look });
  const view = (
    <Branded look={as.look}>
      <ContractView draft={draft} c={c} terms={fillWords(a.body, values)} me={{ name: a.sign1?.name ?? "", mark: a.sign1?.mark ?? null, initials: a.sign1?.initials ?? null }} second={second} signed={a.status === "signed"} load={load} agency={as.agency} logo={as.logo} />
    </Branded>
  );
  return { view, load };
}

const DRAFT = ["contact_id", "second_id", "name", "body", "fields", "expires_on"] as const;
type Draft = Pick<Full, (typeof DRAFT)[number]>;

function Editor({ a: first, data, back, reload, duplicate, onSaved, onSent }: Shared & { onSaved: (d: Partial<Full>) => void; onSent: (name: string, person?: Person) => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const { q: a, state, flush, settled, patch: save, drop } = useDraft<Full, Draft>(first, "agreements", DRAFT, "contract", { reload, onSaved });
  const [people, addPerson] = usePeople(first.companies.contacts);
  const [signer, setSigner] = useState(data.signer);
  const [missing, setMissing] = useState("");
  const [signing, setSigning] = useState(false);
  const [sending, setSending] = useState(false);
  const today = todayIn(ws.timezone);
  const person = people.find((p) => p.id === a.contact_id);
  const { view, load } = useView(a, data, people, signer);
  function patch(part: Partial<Draft>) {
    setMissing("");
    save(part);
  }
  async function send() {
    if (sending) return;
    const why = !person?.email ? "Signatory with an email address required" : a.expires_on && a.expires_on < today ? "Expiry date in the past" : contractBlocked(a, signer, { two: Boolean(a.second_id), alone: true });
    if (why) return setMissing(why);
    const answer = await settle(contractDoubts(a, signer, [a.name, a.companies.name, ws.name, person?.name, people.find((p) => p.id === a.second_id)?.name, ...a.fields.map((f) => f.label)], ws.role !== "member"));
    if (answer === "sign") setSigning(true);
    if (answer !== "go") return;
    setSending(true);
    if ((await settled()) && (await attempt(() => sb.rpc("agreement_send", { p_id: first.id }), "Couldn't send it"))) onSent(a.name, person);
    setSending(false);
  }
  async function remove() {
    if (!(await askConfirm("Delete this draft?", { ok: "Delete", danger: true }))) return;
    drop();
    if (await attempt(() => sb.from("agreements").delete().eq("id", first.id).select("id"), "Couldn't delete it")) router.push("/contracts");
  }
  const details = (
    <>
      {missing ? <ErrorNote message={missing} /> : null}
      <div className="space-y-0.5">
        <Property icon={<Building />} label="Client">
          <button type="button" onClick={() => router.push(`/clients/${a.company_id}`)} className={`${quiet} wrap-anywhere`}>
            {a.companies.name}
          </button>
        </Property>
        <Signatories client={a.companies} people={people} value={a} onAdded={addPerson} onChange={patch} />
        <ExpiryRow value={a.expires_on} today={today} onChange={(expires_on) => patch({ expires_on })} />
      </div>
      {!a.file_id || missing === NO_SIGNER || a.fields.some((f) => f.who === "agency") ? (
        <Section icon={<Signature />} label="Agency signature">
          <AgencySigner signer={signer} onSaved={(s) => { setSigner(s); setMissing(""); }} ask={signing} onAsked={() => setSigning(false)} />
        </Section>
      ) : null}
    </>
  );
  return (
    <Page
      back={back}
      icon={<ScrollText size={14} />}
      title={a.name}
      onRename={(n) => patch({ name: n.slice(0, 200) })}
      badge={<Badge>Draft</Badge>}
      flush
      actions={
        <>
          <SaveState state={state} />
          <Menu
            label="More actions"
            icon={<MoreHorizontal size={16} />}
            items={[
              { label: "Duplicate", icon: <Copy size={14} />, onClick: () => void flush().then((ok) => ok && duplicate()) },
              { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove() },
            ]}
          />
          <Button busy={sending} onClick={() => void send()}>
            <Send size={14} /> Send
          </Button>
        </>
      }
    >
      {a.file_id ? (
        <FieldPlacer id={a.file_id} load={load} pages={a.pages} fields={a.fields} sides={a.second_id ? ["client", "second", "agency"] : ["client", "agency"]} head={details} onChange={(fields) => patch({ fields })} />
      ) : (
        <TwoSides
          edit={
            <div className="space-y-8">
              {details}
              <ContractWriter body={a.body} words={ALONE} onChange={(body) => patch({ body })} />
            </div>
          }
          view={view}
        />
      )}
    </Page>
  );
}

const EMAIL: Record<string, string> = { agreement: "Contract", agreement_reminder: "Reminder", agreement_copy: "Signed copy" };

function SentAgreement({ a, data, back, reload, duplicate }: Shared) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const canMail = useMail();
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const people = a.companies.contacts;
  const half = a.status !== "signed" && a.sign1;
  const status = agreementStatus({ ...a, half }, todayIn(ws.timezone));
  const live = status === "sent" || status === "viewed" || status === "partial";
  // The link of whoever has to act now.
  const token = half ? a.token2 : a.token;
  const { view } = useView(a, data, people, data.signer);
  const run = async (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    if (await what()) reload();
    setBusy(false);
  };
  const edit = async () => {
    if (live && !(await askConfirm("Contract revision", { body: half ? `The signature of ${half.name} will be removed, and the client link is unavailable until the contract is sent again.` : "The client link is unavailable until the contract is sent again.", ok: "Edit contract" }))) return;
    await run(() => attempt(() => sb.rpc("agreement_reopen", { p_id: a.id }), "Couldn't open the contract for editing"));
  };
  const extend = () => run(async () => {
    const r = await attempt(() => sb.rpc("agreement_extend", { p_id: a.id }), "Couldn't extend the contract");
    if (r) notify(`New expiry date: ${fmtDay(r.data as string, { year: true })}`);
    return r;
  });
  const remind = () => run(async () => {
    const r = await attempt(() => sb.rpc("agreement_remind", { p_id: a.id }), "Couldn't send the email");
    if (r) notify(`Email sent to ${r.data as string}`);
    return r;
  });
  const pdf = () => saveFile(`/s/${a.token}/pdf`);
  const emails = a.emails.filter((e) => e.state !== "skipped" && !e.kind.startsWith("team_")).sort((x, y) => x.created_at.localeCompare(y.created_at));
  const last = emails.at(-1);
  const lost = live && last && ["failed", "bounced"].includes(last.state) ? last : null;
  const steps = [
    { at: a.created_at, text: "Created", icon: <ScrollText /> },
    { at: a.sent_at, text: "Sent", icon: <Send /> },
    { at: a.viewed_at, text: "Viewed", icon: <Eye /> },
    { at: a.viewed2_at, text: `Viewed by ${a.sign2?.name ?? a.asked?.second?.name ?? "the second signatory"}`, icon: <Eye /> },
    ...withdrawnSteps(a.withdrawn),
    { at: a.declined_at, text: "Declined", icon: <X /> },
    { at: a.sign1?.at ?? null, text: a.second_id || a.sign2 ? `Signed by ${a.sign1?.name}` : "Signed", icon: <Signature /> },
    { at: a.sign2 ? a.signed_at : null, text: `Signed by ${a.sign2?.name}`, icon: <Signature /> },
    ...emails.map((e) => ({ at: e.sent_at ?? e.created_at, text: ["failed", "bounced"].includes(e.state) ? `Not delivered to ${e.to_email}` : `${EMAIL[e.kind] ?? "Email"} to ${e.to_email}`, icon: ["failed", "bounced"].includes(e.state) ? <CircleAlert /> : <Mail /> })),
  ].filter((s): s is { at: string; text: string; icon: React.JSX.Element } => Boolean(s.at)).sort((x, y) => x.at.localeCompare(y.at));
  return (
    <Page
      back={back}
      icon={<ScrollText size={14} />}
      title={a.name}
      badge={<Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>}
      flush
      actions={
        <>
          <Menu
            label="More actions"
            icon={<MoreHorizontal size={16} />}
            items={[
              ...(live || a.status === "signed" ? [{ label: "Client page", icon: <ExternalLink size={14} />, onClick: () => void window.open(agreementLink(token), "_blank", "noopener") }] : []),
              ...(canMail && live ? [{ label: "Send reminder", icon: <Bell size={14} />, onClick: () => void remind() }] : []),
              ...(live ? [{ label: "Download PDF", icon: <Download size={14} />, onClick: pdf }, { label: "Extend by 14 days", icon: <CalendarClock size={14} />, onClick: () => void extend() }] : []),
              { label: "Duplicate", icon: <Copy size={14} />, onClick: duplicate },
            ]}
          />
          {status === "signed" ? (
            <Button onClick={pdf}>
              <Download size={14} /> Download PDF
            </Button>
          ) : (
            <Button variant={status === "declined" ? "primary" : "ghost"} busy={busy && status === "declined"} onClick={() => void edit()}>
              <Pencil size={14} /> {status === "declined" ? "Revise contract" : "Edit"}
            </Button>
          )}
          {live ? (
            <Button onClick={() => void copyLink(agreementLink(token))}>
              <LinkIcon size={14} /> Copy link
            </Button>
          ) : null}
          {status === "expired" ? (
            <Button busy={busy} onClick={() => void extend()}>
              <CalendarClock size={14} /> Extend by 14 days
            </Button>
          ) : null}
        </>
      }
    >
      <div className="min-h-full bg-canvas px-(--gutter) py-6">
        {lost ? (
          <section role="alert" aria-label="Undelivered email" className="mb-6 flex max-w-[1240px] flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-danger-soft px-4 py-3">
            <CircleAlert size={18} className="text-danger" />
            <div className="min-w-0 flex-1 basis-56">
              <p className="font-medium">Email not delivered</p>
              <p className="wrap-anywhere text-body">{lost.to_email} did not accept it. Please check the address.</p>
            </div>
            <Button variant="ghost" className="!bg-panel" onClick={() => router.push(`/clients/${a.company_id}`)}>
              <Building size={14} /> Open client
            </Button>
          </section>
        ) : null}
        {live && !lost ? <AddressNote asked={half ? a.asked?.second : a.asked?.first} now={people.find((p) => p.id === (half ? a.second_id : a.contact_id))} busy={busy} again={canMail ? () => void remind() : undefined} /> : null}
        {changing ? <ChangeSecond kind="agreement" id={a.id} people={people} first={a.contact_id} second={a.second_id} onClose={() => setChanging(false)} onDone={() => { setChanging(false); reload(); }} /> : null}
        <div className="grid max-w-[1240px] gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10">
          <aside className="space-y-8 lg:order-2">
            <Section icon={<Building />} label="Client">
              <Facts rows={[[<Building key="c" />, a.companies.name], [<CalendarClock key="x" />, live ? `Open until ${fmtDay(a.expires_on, { year: true })}` : null]]} />
            </Section>
            <SignatureParts of={[[a.sign1, a.sign1?.at ?? null], [a.sign2, a.signed_at]]} next={half || (live && (a.second_id || a.asked?.second)) ? (a.asked?.second?.name ?? people.find((p) => p.id === a.second_id)?.name ?? "Second signatory") : null} onChange={live ? () => setChanging(true) : undefined} />
            {a.status === "declined" ? (
              <Section icon={<Message />} label="Decline reason">
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-body">{a.decline_reason ?? "Not provided"}</p>
              </Section>
            ) : null}
            <Section icon={<History />} label="Activity">
              <Facts rows={steps.map((s) => [s.icon, s.text, s.at])} />
            </Section>
          </aside>
          <div className="min-w-0">{view}</div>
        </div>
      </div>
    </Page>
  );
}
