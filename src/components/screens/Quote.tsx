"use client";

import { Branded } from "../Branded";
import { ContractView } from "../ContractView";
import { ProposalEditor, SlideStack } from "../ProposalEditor";
import type { Deck } from "../Slides";
import { contractBlocked, contractDoubts, NO_SIGNER, type Contract, type Second, type Sent, type Signer } from "@/lib/contracts/place";
import { fillWords, wordsOf, type Values } from "@/lib/contracts/words";
import { copySlides, newSlide, type Slide } from "@/lib/proposal";
import { starters } from "@/lib/starters";
import { readProfile } from "@/lib/setup";
import { readBrand, type Look } from "@/lib/brand";
import { useRecent } from "../openTask";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { Banknote, Building, Calendar, CalendarCheck, CalendarClock, CircleAlert, Coins, Copy, CreditCard, Bell, Dollar, Download, ExternalLink, Eye, FileIcon, History, Hourglass, LinkIcon, ListOrdered, Mail, Message, MoreHorizontal, Pencil, Plus, Presentation, Receipt, Repeat, ScrollText, Send, Signature, Sliders, Sparkles, Templates, Trash, Trending, X } from "../Icons";
import { downloadPdf, QuotePaper } from "../QuotePaper";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Badge, Button, Empty, ErrorNote, Field, Loading, Page, Property, quiet, Section, Segmented, TabNav, TextArea, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { fmtDay } from "@/lib/format";
import { formatMoney } from "@/lib/books/money";
import { quotePlanBlocked, starter, type Plan } from "@/lib/plans";
import { saleState, type ChargeStatus, type Repeat as Every } from "@/lib/sales";
import { addDays, blocked, box, NEED, needsOf, NO_STRIPE, OPEN_DAYS, startWords, statusOf, stayWords, todayIn, withPack, type Starts } from "@/lib/quotes";
import { cardWords, MethodIcon, PAYMENT, paymentState, type Payment } from "./payBits";
import { AgencySigner, settle } from "./AgencySigner";
import { CONTRACT } from "./Documents";
import { attempt, copyLink, makeQuote, QUOTE, quoteLink, STATUS, type Marks, type Quote } from "./quoteBits";
import { AddressNote, CARE, ChangeSecond, Facts, LinkDialog, shownAs, SignatureParts, withdrawnSteps, type Care } from "./sentBits";
import { ProjectPart, ProjectRow } from "./QuoteProject";
import { PercentRow, SaveState, TaxRow, useDraft } from "./useDraft";
import { Pricing, previewOf } from "./Packages";
import { PlanEditor } from "./PlanEditor";
import type { Service } from "./QuoteLines";
import { ExpiryRow, Signatories, type Person } from "./Signatories";

type Email = { kind: string; to_email: string; state: "waiting" | "sent" | "skipped" | "failed" | "bounced" | "spam"; created_at: string; sent_at: string | null };
type Full = Quote & Care & { /** The template it had, when that was deleted. */ lost_contract: string | null; terms: string; marks: Marks | null; emails: Email[]; companies: { id: string; name: string; billing: { failed_on: string | null } | null; contacts: Person[] }; payments: Payment[]; /** The invoice its payment plan goes on with. */ sales: Made[]; pay_attempts: { state: string; failure: string | null; created_at: string }[] };
type Made = { id: string; number: number | null; status: "draft" | "sent" | "void"; plan: Plan; repeat: Every | null; stopped_at: string | null; failed_on: string | null; invoices: { status: ChargeStatus; due_on: string }[] };
type Loaded = { quote: Full | null; logo: string | null; look: Look | null; signer: Signer | null; about: string; contracts: Contract[]; proposals: { id: string; name: string; slides: Slide[] }[]; services: Service[]; stripe: boolean };

/** One quote: an editor with the client's page beside it while it's a draft, and the page with what happened after. */
export function QuoteScreen({ id, ai }: { id: string; ai: boolean }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  // Kept here, because the draft's own screen goes away as soon as a refresh sees the quote as sent.
  const [sent, setSent] = useState<{ q: Quote; person?: Person } | null>(null);
  useRecent("quote", id);
  const rec = useLoad(
    async (): Promise<Loaded> => {
      const [q, w, s, a, k, p] = await Promise.all([
        sb.from("quotes").select(`${QUOTE}, ${CARE}, lost_contract, terms, marks, companies(id, name, billing(failed_on), contacts!contacts_company_fkey(id, name, email)), payments(${PAYMENT}), sales(id, number, status, plan, repeat, stopped_at, failed_on, invoices(status, due_on)), pay_attempts(state, failure, created_at), emails(kind, to_email, state, created_at, sent_at)`).eq("id", id).eq("workspace_id", ws.id).maybeSingle(),
        sb.from("workspaces").select("logo, brand, signer").eq("id", ws.id).single(),
        sb.from("services").select("id, name, description, price, every, rate").eq("workspace_id", ws.id).order("created_at"),
        sb.from("stripe_accounts").select("charges_enabled").eq("workspace_id", ws.id).maybeSingle(),
        sb.from("contracts").select(CONTRACT).eq("workspace_id", ws.id).order("created_at"),
        sb.from("proposals").select("id, name, slides").eq("workspace_id", ws.id).order("created_at"),
      ]);
      const error = q.error ?? w.error ?? s.error ?? a.error ?? k.error ?? p.error;
      if (error) throw new Error(error.message);
      return { quote: q.data as unknown as Full | null, logo: w.data!.logo, look: Object.keys(w.data!.brand as object).length ? readBrand(w.data!.brand) : null, signer: w.data!.signer as Signer | null, about: readBrand(w.data!.brand).about, contracts: k.data as unknown as Contract[], proposals: p.data as Loaded["proposals"], services: s.data as Service[], stripe: Boolean(a.data?.charges_enabled) };
    },
    `quote:${id}`,
    `scr:${ws.id}:quote:${id}`,
  );
  const back = { label: "Quotes", onClick: () => router.push("/quotes") };
  const data = rec.data;
  // The page of a client who was moved in is kept as a quote, and has its own screen.
  const moved = data?.quote?.starts === "day";
  useEffect(() => {
    if (moved) router.replace(`/clients/moves/${id}`);
  }, [moved, id, router]);
  if (!data?.quote || moved)
    return (
      <Page icon={<FileIcon size={14} />} title={data && !moved ? "Quote not found" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : data && !moved ? <Empty figure="query" title="Quote not found" action={<Button onClick={back.onClick}>All quotes</Button>} /> : <Loading shape="record" />}
      </Page>
    );
  // What the first of two people signed is what the quote is, while the second one hasn't.
  const { half } = data.quote;
  const q: Full = half ? { ...data.quote, lines: half.lines, terms: half.terms, marks: half.marks, signature: half.signature } : data.quote;
  const shared = {
    data,
    back,
    ai,
    reload: rec.reload,
    duplicate: async () => {
      const made = await makeQuote(sb, ws, q.company_id, q);
      if (made) router.push(`/quotes/${made}`);
    },
  };
  // A new version, or a send, starts the screen again from what's saved.
  return (
    <>
      {q.status === "draft" ? (
        <Editor key={`${q.id}:${q.version}`} {...shared} q={q} onSaved={(next) => rec.set((d) => (d ? { ...d, quote: { ...d.quote!, ...next } } : d))} onSent={(to, person) => setSent({ q: to, person })} />
      ) : (
        <SentQuote key={`${q.id}:${q.version}`} {...shared} q={q} />
      )}
      {sent?.q.id === id ? <LinkDialog noun="quote" title={sent.q.title} link={quoteLink(sent.q.token)} person={sent.person} onClose={() => { setSent(null); rec.reload(); }} /> : null}
    </>
  );
}

type Shared = { data: Loaded; back: { label: string; onClick: () => void }; reload: () => void; duplicate: () => void; q: Full; ai: boolean };

/** The names and looks it shows: its own once it's signed. */
const nameFor = (q: Full, data: Loaded, agency: string) => shownAs(q.kept, { agency, client: q.companies.name, logo: data.logo, look: data.look });

function usePaper(q: Full, data: Loaded) {
  const { ws } = useApp();
  const as = nameFor(q, data, ws.name);
  return { ...q, agency: as.agency, logo: as.logo, client: as.client, renews: q.renews ? { on: q.renew_on } : null, expires_on: q.expires_on ?? addDays(todayIn(ws.timezone), OPEN_DAYS) };
}

const COLUMN = "mx-auto w-full max-w-[600px]";

/** What the slides say about the quote they belong to. */
const deckOf = (q: Full, data: Loaded, agency: string, today: string): Deck => ({ ...(({ agency: by, logo, client }) => ({ agency: by, logo, client }))(nameFor(q, data, agency)), title: q.title, date: fmtDay(q.sent_at ?? today, { year: true }), lines: q.lines, packages: q.packages, taxBp: q.tax_bp, currency: q.currency });

/** The contract as the client gets it: the one picked while it's a draft, and the copy that was sent after that. */
function useContract(q: Full, data: Loaded) {
  const { sb, ws } = useApp();
  const today = todayIn(ws.timezone);
  const values: Values = q.signature?.values ?? wordsOf({ ...q, client: q.companies.name, signatory: (q.status === "draft" ? null : q.asked?.first?.name) ?? q.companies.contacts.find((c) => c.id === q.contact_id)?.name ?? "", agency: ws.name }, today);
  const picked = data.contracts.find((k) => k.id === q.contract_id);
  const kept = q.status === "draft" ? (picked ? { name: picked.name, ...(picked.file_id ? { file: picked.file_id, pages: picked.pages, fields: picked.fields } : {}), signer: data.signer ? { ...data.signer, on: today } : undefined } : null) : (q.contract ?? (q.terms.trim() ? { name: "Service agreement" } : null));
  const c: Sent | null = kept ? { ...kept, values, filled: { ...q.signature?.fields, ...q.signature2?.fields } } : null;
  const terms = q.status === "signed" || q.half ? q.terms : fillWords(q.status === "draft" ? (picked?.body ?? "") : q.terms, values);
  const load = async () => (c?.file ? (((await sb.from("files").select("data").eq("id", c.file).single()).data?.data as string | undefined) ?? null) : null);
  const other = q.companies.contacts.find((p) => p.id === q.second_id);
  const asked = q.status === "draft" ? undefined : q.asked?.second;
  const second: Second | null = other || asked || q.signature2 || q.half ? { person: asked?.name ?? other?.name, name: q.signature2?.name ?? null, on: q.signature2?.on, mark: q.marks2?.mark ?? null, initials: q.marks2?.initials ?? null } : null;
  const as = nameFor(q, data, ws.name);
  const view = c ? <ContractView draft={q.status === "draft"} c={c} terms={terms} me={{ name: q.signature?.name ?? "", mark: q.marks?.mark ?? null, initials: q.marks?.initials ?? null }} second={second} signed={q.status === "signed"} load={load} agency={as.agency} logo={as.logo} /> : null;
  return { picked, view };
}

// The draft ------------------------------------------------------------------------------------------------------------

type Draft = Pick<Full, "contact_id" | "second_id" | "title" | "intro" | "lines" | "packages" | "plan" | "tax_bp" | "starts" | "min_months" | "yearly_bp" | "expires_on" | "proposal" | "contract_id" | "lost_contract" | "project_to" | "project_id">;
type Part = "proposal" | "pricing" | "contract";

function Editor({ q: first, data, ai, back, reload, duplicate, onSaved, onSent }: Shared & { onSaved: (d: Partial<Full>) => void; onSent: (q: Quote, person?: Person) => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const from = useSearchParams().get("part");
  const { q, state, flush, patch, drop } = useDraft<Full, Draft>(first, (part) => sb.from("quotes").update(part).eq("id", first.id).select("id"), "quote", { reload, onSaved });
  const [people, setPeople] = useState(first.companies.contacts);
  const [side, setSide] = useState<"edit" | "preview">("edit");
  // What was missing when Send was last pressed. Each one goes away as soon as it's there.
  const [asked, setAsked] = useState<{ list: string[] }>({ list: [] });
  const column = useRef<HTMLDivElement>(null);
  const [sending, setSending] = useState(false);
  const [part, setPart] = useState<Part>((["proposal", "contract"] as const).find((p) => p === from) ?? "pricing");
  const [tab, setTab] = useState("");
  const [slide, setSlide] = useState<string | null>(null);
  const [signerNow, setSignerNow] = useState(data.signer);
  const paper = usePaper({ ...q, lines: withPack(q.lines, previewOf(q, tab)) }, data);
  const contract = useContract({ ...q, companies: { ...q.companies, contacts: people } }, { ...data, signer: signerNow });
  const signer = people.find((p) => p.id === q.contact_id);
  const today = todayIn(ws.timezone);

  const needs = needsOf(q, signer?.email, data.stripe);
  const [signing, setSigning] = useState(false);
  const deal = lostContract(q) ?? contractBlocked(contract.picked, signerNow, { two: Boolean(q.second_id) });
  const why = needs[0] ?? blocked(q, signer?.email, today, data.stripe, Boolean(q.companies.billing?.failed_on)) ?? quotePlanBlocked(q.plan, q, today) ?? deal;
  const missing = needs.length ? needs : why ? [why] : [];
  const shown = asked.list.filter((m) => missing.includes(m));
  const need = (m: string) => (shown.includes(m) ? m : undefined);
  const above = shown.filter((m) => (m === NO_STRIPE || !Object.values(NEED).includes(m)) && !(part === "contract" && m === lostContract(q)));
  // Send goes to the first field that's empty, or else to the note above them.
  useEffect(() => {
    if (!asked.list.length) return;
    const all = [...(column.current?.querySelectorAll<HTMLElement>("[data-need]") ?? [])].filter((e) => e.querySelector("[role=alert]"));
    const at = all.find((e) => e.dataset.need !== "note") ?? all[0];
    at?.scrollIntoView({ block: "nearest" });
    at?.querySelector<HTMLElement>("textarea, button")?.focus({ preventScroll: true });
  }, [asked]);

  async function send() {
    if (sending) return;
    if (why) {
      setAsked({ list: missing });
      setPart(!needs.length && why === deal ? "contract" : "pricing");
      setSide("edit");
      return;
    }
    const k = contract.picked;
    const answer = await settle(contractDoubts(k, signerNow, [q.title, q.intro, q.companies.name, ws.name, signer?.name, people.find((p) => p.id === q.second_id)?.name, k?.name, ...q.lines.flatMap((l) => [l.name, l.description]), ...q.packages.map((x) => x.name), ...(k?.fields ?? []).map((f) => f.label), JSON.stringify(q.proposal)], ws.role !== "member"));
    if (answer !== "go") {
      if (answer === "sign") {
        setPart("contract");
        setSide("edit");
        setSigning(true);
      }
      return;
    }
    setSending(true);
    if ((await flush()) && (await attempt(() => sb.rpc("quote_send", { p_id: first.id }), "Couldn't send it"))) onSent(q, signer);
    setSending(false);
  }
  async function remove() {
    if (!(await askConfirm(`Delete quote ${q.number}?`, { ok: "Delete", danger: true }))) return;
    drop();
    if (await attempt(() => sb.from("quotes").delete().eq("id", first.id).select("id"), "Couldn't delete it")) router.push("/quotes");
  }

  return (
    <Page
      back={back}
      icon={<FileIcon size={14} />}
      title={`Quote ${q.number}`}
      badge={<Badge>Draft</Badge>}
      flush
      tabs={<TabNav<Part> look="line" label="Quote" value={part} onChange={setPart} tabs={[{ value: "pricing", label: "Quote", icon: <FileIcon /> }, { value: "proposal", label: "Proposal", icon: <Presentation />, count: q.proposal.length || undefined }, { value: "contract", label: "Contract", icon: <ScrollText /> }]} />}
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
      <div className="flex justify-center border-b border-line p-2 lg:hidden">
        <Segmented value={side} onChange={setSide} options={[{ value: "edit", label: "Editor", icon: <Pencil size={14} /> }, { value: "preview", label: "Preview", icon: <Eye size={14} /> }]} />
      </div>
      <div className="lg:grid lg:h-full lg:grid-cols-2">
        <div className={`min-h-0 overflow-y-auto px-(--gutter) py-6 ${side === "edit" ? "" : "hidden lg:block"}`}>
          <div ref={column} className="max-w-[720px] space-y-8">
            {above.length ? (
              <div data-need="note" className="space-y-3">
                {above.map((m) => <ErrorNote key={m} message={m} />)}
                {above.includes(NO_STRIPE) && ws.role === "owner" ? (
                  <Button variant="ghost" onClick={() => router.push("/settings/payments")}>
                    <LinkIcon size={14} /> Stripe settings
                  </Button>
                ) : null}
              </div>
            ) : null}
            {part === "proposal" ? (
              q.proposal.length ? (
                <div>
                  <ProposalEditor slides={q.proposal} lines={q.lines} open={slide} setOpen={setSlide} onChange={(proposal) => patch({ proposal })} />
                  <ProposalActions q={q} onClear={() => patch({ proposal: [] })} onSaved={reload} onAi={ai ? () => void flush().then((ok) => ok && router.push(`/proposals/build/${first.id}`)) : undefined} />
                </div>
              ) : (
                <ProposalStart data={data} onAi={ai ? () => void flush().then((ok) => ok && router.push(`/proposals/new?quote=${first.id}`)) : undefined} onPick={(proposal) => { patch({ proposal }); setSlide(null); }} />
              )
            ) : part === "contract" ? (
              <ContractPart q={q} data={data} signer={signerNow} setSigner={setSignerNow} patch={patch} signing={signing} onSigned={() => setSigning(false)} />
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field icon={<Building />} label="Client">
                    <button type="button" onClick={() => router.push(`/clients/${q.company_id}`)} className={`${quiet} -ml-2 flex items-center font-medium wrap-anywhere`}>
                      {q.companies.name}
                    </button>
                  </Field>
                  <Signatories boxed client={q.companies} people={people} value={q} error={need(NEED.signer)} onAdded={(p) => setPeople((now) => [...now, p])} onChange={patch} />
                  <div data-need className="sm:col-span-2">
                    <Field icon={<FileIcon />} label="Title" error={need(NEED.title)}>
                      <TextArea aria-label="Title" aria-invalid={Boolean(need(NEED.title)) || undefined} placeholder="Quote title" rows={1} maxLength={200} className={`${GROWS} font-medium`} value={q.title} onChange={(e) => patch({ title: e.target.value.replace(/\s*\n\s*/g, " ") })} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
                    </Field>
                  </div>
                  <div className="sm:col-span-2">
                    <Field icon={<Message />} label="Introduction">
                      <TextArea aria-label="Introduction" placeholder="Message to the client" rows={1} maxLength={4000} className={`${GROWS} leading-relaxed`} value={q.intro} onChange={(e) => patch({ intro: e.target.value })} />
                    </Field>
                  </div>
                </div>
                <Pricing id={first.id} error={need(NEED.service)} value={q} currency={q.currency} taxBp={q.tax_bp} services={data.services} tab={tab} setTab={setTab} onChange={(o) => patch(o)} onSavedService={reload} />
                <Schedule q={q} tab={tab} patch={patch} today={today} />
                <Terms q={q} patch={patch} today={today} />
              </>
            )}
          </div>
        </div>
        <div className={`min-h-0 overflow-y-auto border-line bg-canvas px-4 py-6 md:px-8 md:py-8 lg:border-l ${side === "preview" ? "" : "hidden lg:block"}`}>
          <div className={part === "pricing" && !q.packages.length ? COLUMN : "mx-auto w-full max-w-[760px]"}>
            <p className="label-mono mb-3 hidden items-center gap-1.5 lg:flex">
              <Eye size={14} /> Preview
            </p>
            <Branded look={data.look}>
              {part === "proposal" ? (
                q.proposal.length ? <SlideStack slides={q.proposal} d={deckOf(q, data, ws.name, today)} open={slide} onOpen={setSlide} /> : <Empty compact figure="format" title="No proposal" />
              ) : part === "contract" ? (
                (contract.view ?? <Empty compact figure="padlock" title="No contract" />)
              ) : (
                <QuotePaper q={paper} onPack={q.packages.length ? setTab : undefined} />
              )}
            </Branded>
          </div>
        </div>
      </div>
    </Page>
  );
}

/** A box as tall as one line that grows with what is typed. */
const GROWS = "block min-h-8 resize-none field-sizing-content !py-1.5 wrap-anywhere";

const TERMS = [0, 3, 6, 12].map((n) => ({ value: n, label: stayWords(n) }));

/** A quote without slides yet: the AI, a template or starter, or one empty slide. */
function ProposalStart({ data, onPick, onAi }: { data: Loaded; onPick: (s: Slide[]) => void; onAi?: () => void }) {
  const { ws } = useApp();
  const { focus } = readProfile(ws.profile);
  const options = [
    ...data.proposals.map((p) => ({ key: p.id, icon: <Templates />, label: p.name, note: `${p.slides.length} slides`, slides: () => copySlides(p.slides) })),
    ...starters(data.about, focus).map((s) => ({ key: s.key, icon: <Presentation />, label: s.name, note: "Starter", slides: s.slides })),
    { key: "blank", icon: <Plus />, label: "Blank proposal", note: "Cover only", slides: () => [newSlide("cover")] },
  ];
  return (
    <Section icon={<Presentation />} label="New proposal" actions={onAi ? <Button onClick={onAi}><Sparkles size={14} /> Create with AI</Button> : null}>
      <ul className="mt-1 divide-y divide-line-light">
        {options.map((o) => (
          <li key={o.key} className="py-1">
            <button type="button" onClick={() => onPick(o.slides())} className="-mx-2 flex min-h-9 w-[calc(100%+16px)] items-center gap-2 rounded-md px-2 text-left hover:bg-hover [&_svg]:size-4 [&_svg]:text-faint">
              {o.icon}
              <span className="min-w-0 flex-1 wrap-anywhere">{o.label}</span>
              <span className="text-muted">{o.note}</span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ProposalActions({ q, onClear, onSaved, onAi }: { q: Full; onClear: () => void; onSaved: () => void; onAi?: () => void }) {
  const { sb, ws } = useApp();
  async function keep() {
    const made = await attempt(() => sb.from("proposals").insert({ workspace_id: ws.id, name: q.title.trim() || "Proposal", slides: copySlides(q.proposal) }).select("id").single(), "Couldn't save the template");
    if (!made) return;
    notify("Template saved");
    onSaved();
  }
  return (
    <div className="mt-6 flex flex-wrap gap-1.5 border-t border-line-light pt-4">
      {onAi ? (
        <Button variant="ghost" onClick={onAi}>
          <Sparkles size={14} /> AI assistant
        </Button>
      ) : null}
      {ws.role === "member" ? null : (
        <Button variant="ghost" onClick={() => void keep()}>
          <Templates size={14} /> Save as template
        </Button>
      )}
      <Button variant="ghost" onClick={() => void askConfirm("Remove the proposal?", { ok: "Remove", danger: true }).then((ok) => ok && onClear())}>
        <Trash size={14} /> Remove proposal
      </Button>
    </div>
  );
}

/** Its template was deleted, and nothing was picked since. */
const lostContract = (q: Pick<Full, "lost_contract" | "contract_id">) => (q.lost_contract && !q.contract_id ? `The contract template “${q.lost_contract}” was deleted. Please choose a contract, or None.` : null);

/** Which contract goes with the quote. Its words and fields are edited under Contracts. */
function ContractPart({ q, data, signer, setSigner, patch, signing, onSigned }: { signing: boolean; onSigned: () => void; q: Full; data: Loaded; signer: Signer | null; setSigner: (s: Signer) => void; patch: (p: Partial<Draft>) => void }) {
  const { ws } = useApp();
  const router = useRouter();
  const admin = ws.role !== "member";
  const picked = data.contracts.find((k) => k.id === q.contract_id);
  const lost = lostContract(q);
  const why = lost ?? contractBlocked(picked, signer, { two: Boolean(q.second_id) });
  return (
    <div className="space-y-8">
      <Section
        icon={<ScrollText />}
        label="Contract"
        actions={
          admin ? (
            <Button variant="plain" onClick={() => router.push(picked ? `/contracts/${picked.id}` : "/contracts/templates")}>
              {picked ? <Pencil size={14} /> : <Plus size={14} />} {picked ? "Edit contract" : "New contract"}
            </Button>
          ) : null
        }
      >
        <div className="mt-1 space-y-0.5">
          <Property icon={<ScrollText />} label="Template">
            <Select className={quiet} ariaLabel="Contract template" value={lost ? "lost" : (q.contract_id ?? "")} placeholder="Choose…" onChange={(v) => patch({ contract_id: v || null, lost_contract: null })} options={[{ value: "", label: "None" }, ...data.contracts.map((k) => ({ value: k.id, label: k.name, hint: k.file_id ? "PDF" : undefined }))]} />
          </Property>
        </div>
        {why && why !== NO_SIGNER ? <div className="mt-3"><ErrorNote message={why} /></div> : null}
      </Section>
      {picked ? (
        <Section icon={<Signature />} label="Agency signature">
          <AgencySigner signer={signer} onSaved={setSigner} ask={signing} onAsked={onSigned} />
        </Section>
      ) : null}
    </div>
  );
}

/** How the one-time work is paid. A plan made before the services are there stays in sight. */
function Schedule({ q, tab, patch, today }: { q: Full; tab: string; patch: (p: Partial<Draft>) => void; today: string }) {
  // Going back and forth keeps the plan that was made.
  const [kept, keep] = useState<Plan>([]);
  if (!q.plan.length && !q.lines.some((l) => l.every === "once")) return null;
  const pack = previewOf(q, tab);
  const { total } = box(withPack(q.lines, pack), "once", q.tax_bp);
  return (
    <Section icon={<CalendarClock />} label="One-time payment schedule">
      <div className="mt-2">
        <Segmented value={q.plan.length ? "plan" : "full"} onChange={(v) => { if (v === "full") keep(q.plan); patch({ plan: v === "full" ? [] : kept.length ? kept : starter("half") }); }} options={[{ value: "full", label: "Full amount", icon: <Banknote /> }, { value: "plan", label: "Payment plan", icon: <Coins /> }]} />
      </div>
      {q.plan.length ? (
        <div className="mt-2 space-y-0.5">
          <PlanEditor plan={q.plan} total={total} currency={q.currency} start={<span className="px-2 text-muted">At signing</span>} after={today} of={q.packages.find((k) => k.id === pack)?.name.trim()} onChange={(plan) => patch({ plan })} />
        </div>
      ) : null}
    </Section>
  );
}

function Terms({ q, patch, today }: { q: Full; patch: (p: Partial<Draft>) => void; today: string }) {
  // One-time work has no start or minimum term, on the client's page neither.
  const repeats = q.lines.some((l) => l.every !== "once");
  return (
    <Section icon={<Sliders />} label="Terms">
      <div className="mt-1 space-y-0.5">
        {/* A renewal starts when it takes the place of the services before it. */}
        {q.renews || !repeats ? null : (
          <Property icon={<CalendarCheck />} label="Billing start">
            <Select<Starts> className={quiet} ariaLabel="Billing start" value={q.starts} onChange={(starts) => patch({ starts })} options={(["sign", "first"] as const).map((v) => ({ value: v, label: startWords(v) }))} />
          </Property>
        )}
        {repeats ? (
          <Property icon={<Hourglass />} label="Minimum term">
            <Select className={quiet} ariaLabel="Minimum term" value={q.min_months} onChange={(min_months) => patch({ min_months })} options={TERMS} />
          </Property>
        ) : null}
        {repeats || q.yearly_bp ? <PercentRow icon={<Trending />} label="Yearly increase" none="None" most={2500} bp={q.yearly_bp} onChange={(yearly_bp) => patch({ yearly_bp })} /> : null}
        {q.renew_on || q.renews ? (
          <Property icon={<Repeat />} label="Replaces">
            <span className="px-2 py-1.5">Current services{q.renew_on ? ` from ${fmtDay(q.renew_on, { year: true })}` : ""}</span>
          </Property>
        ) : null}
        <ProjectRow q={q} client={q.companies.id} patch={patch} />
        <ExpiryRow value={q.expires_on} today={today} onChange={(expires_on) => patch({ expires_on })} />
        <TaxRow bp={q.tax_bp} onChange={(tax_bp) => patch({ tax_bp })} />
      </div>
    </Section>
  );
}

// After it's sent --------------------------------------------------------------------------------------------------------

/** What an email about a quote is called in its history. */
const EMAIL: Record<string, string> = { quote: "Quote", quote_reminder: "Reminder", quote_unpaid: "Payment reminder", quote_paid: "Signed copy", quote_failed: "Failed payment notice", quote_copy: "Signed copy", quote_ready: "Payment request", quote_signed: "Signed copy", receipt: "Receipt" };

function SentQuote({ q, data, back, reload, duplicate }: Shared) {
  const { sb, ws } = useApp();
  const canMail = useMail();
  const router = useRouter();
  const status = statusOf(q, todayIn(ws.timezone));
  const paper = usePaper(q, data);
  const contract = useContract(q, data);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const personOf = (id: string | null) => q.companies.contacts.find((p) => p.id === id);
  const live = status === "sent" || status === "viewed" || status === "partial";
  // The link of whoever has to act now.
  const link = quoteLink(q.half ? q.token2 : q.token);
  const run = async (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    if (await what()) reload();
    setBusy(false);
  };
  const edit = async () => {
    if (live && !(await askConfirm("Quote revision", { body: q.half ? `The signature of ${q.half.signature.name} will be removed, and the client link is unavailable until the quote is sent again.` : "The client link is unavailable until the quote is sent again.", ok: "Edit quote" }))) return;
    await run(() => attempt(() => sb.rpc("quote_reopen", { p_id: q.id }), "Couldn't open the quote for editing"));
  };
  const extend = () => run(async () => {
    const r = await attempt(() => sb.rpc("quote_extend", { p_id: q.id }), "Couldn't extend the quote");
    if (r) notify(`New expiry date: ${fmtDay(r.data as string, { year: true })}`);
    return r;
  });
  const pdf = () => downloadPdf(q.token);
  const remind = () => run(async () => {
    const r = await attempt(() => sb.rpc("quote_remind", { p_id: q.id }), "Couldn't send the email");
    if (r) notify(`Email sent to ${r.data as string}`);
    return r;
  });
  const open = live || status === "unpaid";
  // The copy after signing waits half an hour for the payment, so until then it isn't one that went.
  const emails = q.emails.filter((e) => e.state !== "skipped" && !e.kind.startsWith("team_") && !(e.kind === "quote_signed" && e.state === "waiting")).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const last = emails.at(-1);
  const lost = open && last && ["failed", "bounced"].includes(last.state) ? last : null;
  const steps = [
    { at: q.created_at, text: "Created", icon: <FileIcon /> },
    { at: q.sent_at, text: "Sent", icon: <Send /> },
    { at: q.viewed_at, text: "Viewed", icon: <Eye /> },
    { at: q.viewed2_at, text: `Viewed by ${q.signature2?.name ?? q.asked?.second?.name ?? "the second signatory"}`, icon: <Eye /> },
    ...withdrawnSteps(q.withdrawn),
    { at: q.declined_at, text: "Declined", icon: <X /> },
    ...(q.half || q.signature2 ? [{ at: q.signature?.at ?? null, text: `Signed by ${q.signature?.name}`, icon: <Signature /> }] : []),
    { at: q.signed_at, text: q.signature2 ? `Signed by ${q.signature2.name}` : "Signed", icon: <Signature /> },
    { at: q.payments.length ? q.paid_at : null, text: q.payments.some((p) => p.state === "processing") ? "Payment submitted" : q.sales.length ? "First payment received" : "Paid", icon: <CreditCard /> },
    ...emails.map((e) => ({ at: e.sent_at ?? e.created_at, text: ["failed", "bounced"].includes(e.state) ? `Not delivered to ${e.to_email}` : `${EMAIL[e.kind] ?? "Email"} to ${e.to_email}`, icon: ["failed", "bounced"].includes(e.state) ? <CircleAlert /> : <Mail /> })),
  ].filter((s): s is { at: string; text: string; icon: React.JSX.Element } => Boolean(s.at)).sort((a, b) => a.at.localeCompare(b.at));
  return (
    <Page
      back={back}
      icon={<FileIcon size={14} />}
      title={`Quote ${q.number}`}
      badge={<Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>}
      flush
      actions={
        <>
          <Menu
            label="More actions"
            icon={<MoreHorizontal size={16} />}
            items={[
              ...(live || q.status === "signed" ? [{ label: "Client page", icon: <ExternalLink size={14} />, onClick: () => void window.open(link, "_blank", "noopener") }] : []),
              ...(canMail && open ? [{ label: "Send reminder", icon: <Bell size={14} />, onClick: () => void remind() }] : []),
              ...(live || status === "unpaid" ? [{ label: "Download PDF", icon: <Download size={14} />, onClick: pdf }, { label: "Extend by 14 days", icon: <CalendarClock size={14} />, onClick: () => void extend() }] : []),
              { label: "Duplicate", icon: <Copy size={14} />, onClick: duplicate },
            ]}
          />
          {status === "signed" ? (
            <Button onClick={pdf}>
              <Download size={14} /> Download PDF
            </Button>
          ) : status === "unpaid" ? null : (
            <Button variant={status === "declined" ? "primary" : "ghost"} busy={busy && status === "declined"} onClick={() => void edit()}>
              <Pencil size={14} /> {status === "declined" ? "Revise quote" : "Edit"}
            </Button>
          )}
          {live || status === "unpaid" ? (
            <Button onClick={() => void copyLink(link)}>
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
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" className="!bg-panel" onClick={() => router.push(`/clients/${q.company_id}`)}>
                <Building size={14} /> Open client
              </Button>
              {canMail ? (
                <Button busy={busy} onClick={() => void remind()}>
                  <Send size={14} /> Send again
                </Button>
              ) : null}
            </div>
          </section>
        ) : null}
        {live && !lost ? <AddressNote asked={q.half ? q.asked?.second : q.asked?.first} now={personOf(q.half ? q.second_id : q.contact_id)} busy={busy} again={canMail ? () => void remind() : undefined} /> : null}
        {changing ? <ChangeSecond kind="quote" id={q.id} people={q.companies.contacts} first={q.contact_id} second={q.second_id} onClose={() => setChanging(false)} onDone={() => { setChanging(false); reload(); }} /> : null}
        <div className="grid max-w-[1240px] gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10">
          <aside className="space-y-8 lg:order-2">
            {q.status === "signed" ? <PaymentPart q={q} /> : null}
            {q.status === "signed" && q.starts !== "day" ? <ProjectPart q={q} client={q.companies.id} reload={reload} /> : null}
            <SignatureParts of={[[q.signature, q.signature?.at ?? q.signed_at], [q.signature2, q.signed_at]]} next={q.half || (live && (q.second_id || q.asked?.second)) ? (q.asked?.second?.name ?? personOf(q.second_id)?.name ?? "Second signatory") : null} onChange={live ? () => setChanging(true) : undefined} />
            {q.status === "declined" ? (
              <Section icon={<Message />} label="Decline reason">
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-body">{q.decline_reason ?? "Not provided"}</p>
              </Section>
            ) : null}
            <Section icon={<History />} label="Activity">
              <Facts rows={steps.map((s) => [s.icon, s.text, s.at])} />
            </Section>
          </aside>
          <Branded look={nameFor(q, data, ws.name).look}>
            <div className="min-w-0 space-y-6">
              {q.proposal.length ? <SlideStack slides={q.proposal} d={deckOf(q, data, ws.name, todayIn(ws.timezone))} /> : null}
              <QuotePaper q={paper} signed={q.status === "signed"} />
              {contract.view}
            </div>
          </Branded>
        </div>
      </div>
    </Page>
  );
}

/** Where the money of a signed quote stands. */
function PaymentPart({ q }: { q: Full }) {
  const { ws } = useApp();
  const router = useRouter();
  const last = [...q.pay_attempts].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const by = [...q.payments].sort((a, b) => b.paid_at.localeCompare(a.paid_at));
  // One a bank refused only counts when nothing came after it.
  const p = by.find((x) => x.state === "paid" || x.state === "processing") ?? by[0];
  const lost = p && (p.state === "failed" || p.state === "returned") ? p : null;
  const [made] = q.sales;
  const charges = made?.invoices.filter((c) => c.status !== "void") ?? [];
  const stands = made ? saleState({ status: made.status, parts: made.plan.length, repeat: made.repeat, stopped: Boolean(made.stopped_at), failing: Boolean(made.failed_on) }, charges, todayIn(ws.timezone)) : null;
  const rows: [React.ReactNode, string | null][] = q.paid_at
    ? [[<Dollar key="a" />, p ? formatMoney(p.amount, p.currency) : "Payment method saved"], [<MethodIcon key="c" kind={p?.kind} />, p?.last4 ? cardWords(p) : null], [<CircleAlert key="f" />, lost ? (lost.failure ?? paymentState(lost)[0]) : null],
        [<Hourglass key="w" />, p?.state === "processing" ? `Processing, expected ${fmtDay(p.expected_on, { year: true })}` : null], [<Calendar key="d" />, fmtDay(q.paid_at, { year: true })], [<ListOrdered key="l" />, stands ? `Payment plan, ${(stands.words ?? stands.label).toLowerCase()}` : null]]
    : [[<Hourglass key="s" />, "Payment pending"], [<CircleAlert key="f" />, lost?.failure ?? last?.failure ?? null], [<CalendarClock key="u" />, `Payment period until ${fmtDay(q.pay_by, { year: true })}`]];
  return (
    <Section icon={<CreditCard />} label="Payment">
      <Facts rows={rows} />
      {q.paid_at ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {made ? (
            <Button variant="ghost" onClick={() => router.push(`/invoices/${made.id}`)}>
              <ListOrdered size={14} /> Invoice {made.number}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => router.push(`/clients/${q.company_id}/billing`)}>
            <Receipt size={14} /> Client billing
          </Button>
        </div>
      ) : null}
    </Section>
  );
}
