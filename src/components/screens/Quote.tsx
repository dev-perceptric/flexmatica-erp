"use client";

import { Branded } from "../Branded";
import { ContractView } from "../ContractView";
import { ProposalEditor, SlideStack } from "../ProposalEditor";
import type { Deck } from "../Slides";
import { contractBlocked, NO_SIGNER, type Contract, type Sent, type Signer } from "@/lib/contracts/place";
import { fillWords, wordsOf, type Values } from "@/lib/contracts/words";
import { copySlides, newSlide, type Slide } from "@/lib/proposal";
import { starters } from "@/lib/starters";
import { readProfile } from "@/lib/setup";
import { readBrand, type Look } from "@/lib/brand";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DateMenu } from "../CellPicker";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { Building, Calendar, CalendarCheck, CalendarClock, CircleAlert, Copy, CreditCard, Bell, Check, Dollar, Download, ExternalLink, Eye, FileIcon, Globe, History, Hourglass, LinkIcon, Mail, Message, MoreHorizontal, Pencil, Percent, Plus, Presentation, Receipt, ScrollText, Send, Signature, Sliders, Sparkles, Templates, Trash, User, UserPlus, X } from "../Icons";
import { Modal } from "../Overlay";
import { downloadPdf, QuotePaper } from "../QuotePaper";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { announceChange, Badge, Button, Empty, ErrorNote, IconButton, Loading, Page, Property, quiet, Section, Segmented, timeAgo, useApp, useLoad, when, Soft } from "../ui";
import { notify } from "../Undo";
import { fmtDay } from "@/lib/format";
import { plainError, withRetry } from "@/lib/retry";
import { formatMoney } from "@/lib/books/money";
import { addDays, blocked, fromBp, NO_STRIPE, OPEN_DAYS, startWords, statusOf, stayWords, toBp, todayIn, type Line, type Starts } from "@/lib/quotes";
import { cardWords, MethodIcon, PAYMENT, paymentState, type Payment } from "./payBits";
import { AgencySigner } from "./AgencySigner";
import { CONTRACT } from "./Documents";
import { attempt, makeQuote, QUOTE, quoteLink, STATUS, type Quote } from "./quoteBits";
import { QuoteLines, type Service } from "./QuoteLines";
import { NewRecord } from "./shared";

type Person = { id: string; name: string; email: string | null };
type Email = { kind: string; to_email: string; state: "waiting" | "sent" | "skipped" | "failed" | "bounced" | "spam"; created_at: string; sent_at: string | null };
type Full = Quote & { terms: string; marks: { mark: string; initials: string | null } | null; emails: Email[]; companies: { id: string; name: string; billing: { failed_on: string | null } | null; contacts: Person[] }; payments: Payment[]; pay_attempts: { state: string; failure: string | null; created_at: string }[] };
type Loaded = { quote: Full | null; logo: string | null; look: Look | null; signer: Signer | null; about: string; contracts: Contract[]; proposals: { id: string; name: string; slides: Slide[] }[]; services: Service[]; stripe: boolean };
/** How long after the last key a draft is saved. */
const PAUSE = 600;

/** One quote: an editor with the client's page beside it while it's a draft, and the page with what happened after. */
export function QuoteScreen({ id, ai }: { id: string; ai: boolean }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  // Kept here, because the draft's own screen goes away as soon as a refresh sees the quote as sent.
  const [sent, setSent] = useState<{ q: Quote; person?: Person } | null>(null);
  const rec = useLoad(
    async (): Promise<Loaded> => {
      const [q, w, s, a, k, p] = await Promise.all([
        sb.from("quotes").select(`${QUOTE}, terms, marks, companies(id, name, billing(failed_on), contacts!contacts_company_fkey(id, name, email)), payments(${PAYMENT}), pay_attempts(state, failure, created_at), emails(kind, to_email, state, created_at, sent_at)`).eq("id", id).eq("workspace_id", ws.id).maybeSingle(),
        sb.from("workspaces").select("logo, brand, signer").eq("id", ws.id).single(),
        sb.from("services").select("id, name, description, price, every").eq("workspace_id", ws.id).order("created_at"),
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
  if (!data?.quote)
    return (
      <Page icon={<FileIcon size={14} />} title={data ? "Quote not found" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : data ? <Empty figure="query" title="Quote not found" action={<Button onClick={back.onClick}>All quotes</Button>} /> : <Loading shape="record" />}
      </Page>
    );
  const q = data.quote;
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
      {sent?.q.id === id ? <LinkDialog {...sent} onClose={() => { setSent(null); rec.reload(); }} /> : null}
    </>
  );
}

type Shared = { data: Loaded; back: { label: string; onClick: () => void }; reload: () => void; duplicate: () => void; q: Full; ai: boolean };

function usePaper(q: Full, data: Loaded) {
  const { ws } = useApp();
  return { ...q, agency: ws.name, logo: data.logo, client: q.companies.name, expires_on: q.expires_on ?? addDays(todayIn(ws.timezone), OPEN_DAYS) };
}

const COLUMN = "mx-auto w-full max-w-[600px]";

/** What the slides say about the quote they belong to. */
const deckOf = (q: Full, data: Loaded, agency: string, today: string): Deck => ({ agency, logo: data.logo, client: q.companies.name, title: q.title, date: fmtDay(q.sent_at ?? today, { year: true }), lines: q.lines, taxBp: q.tax_bp, currency: q.currency });

/** The contract as the client gets it: the one picked while it's a draft, and the copy that was sent after that. */
function useContract(q: Full, data: Loaded) {
  const { sb, ws } = useApp();
  const today = todayIn(ws.timezone);
  const values: Values = q.signature?.values ?? wordsOf({ ...q, client: q.companies.name, signatory: q.companies.contacts.find((c) => c.id === q.contact_id)?.name ?? "", agency: ws.name }, today);
  const picked = data.contracts.find((k) => k.id === q.contract_id);
  const kept = q.status === "draft" ? (picked ? { name: picked.name, ...(picked.file_id ? { file: picked.file_id, pages: picked.pages, fields: picked.fields } : {}), signer: data.signer ? { ...data.signer, on: today } : undefined } : null) : (q.contract ?? (q.terms.trim() ? { name: "Service agreement" } : null));
  const c: Sent | null = kept ? { ...kept, values, filled: q.signature?.fields ?? {} } : null;
  const terms = q.status === "signed" ? q.terms : fillWords(q.status === "draft" ? (picked?.body ?? "") : q.terms, values);
  const load = async () => (c?.file ? (((await sb.from("files").select("data").eq("id", c.file).single()).data?.data as string | undefined) ?? null) : null);
  const view = c ? <ContractView c={c} terms={terms} me={{ name: q.signature?.name ?? "", mark: q.marks?.mark ?? null, initials: q.marks?.initials ?? null }} signed={q.status === "signed"} load={load} agency={ws.name} logo={data.logo} /> : null;
  return { picked, view };
}

// The draft ------------------------------------------------------------------------------------------------------------

type Draft = Pick<Full, "contact_id" | "title" | "intro" | "lines" | "tax_bp" | "starts" | "min_months" | "expires_on" | "proposal" | "contract_id">;
type Part = "proposal" | "pricing" | "contract";

function Editor({ q: first, data, ai, back, reload, duplicate, onSaved, onSent }: Shared & { onSaved: (d: Partial<Full>) => void; onSent: (q: Quote, person?: Person) => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const asked = useSearchParams().get("part");
  const [q, setQ] = useState(first);
  const [people, setPeople] = useState(first.companies.contacts);
  const [side, setSide] = useState<"edit" | "preview">("edit");
  const [state, setState] = useState<"" | "saving" | "saved" | "failed">("");
  const [missing, setMissing] = useState("");
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(false);
  const [part, setPart] = useState<Part>((["proposal", "contract"] as const).find((p) => p === asked) ?? "pricing");
  const [slide, setSlide] = useState<string | null>(null);
  const [signerNow, setSignerNow] = useState(data.signer);
  // What isn't in the database yet, saved one after another so an older save never lands on a newer one.
  const waiting = useRef<Partial<Draft>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const line = useRef<Promise<boolean>>(Promise.resolve(true));

  function flush(): Promise<boolean> {
    clearTimeout(timer.current);
    line.current = line.current.then(async () => {
      const part = waiting.current;
      if (!Object.keys(part).length) return true;
      waiting.current = {};
      setState("saving");
      const { data: rows, error } = await withRetry(() => sb.from("quotes").update(part).eq("id", first.id).select("id"));
      if (error || !rows?.length) {
        // Newer typing wins over what failed; both go with the next try.
        waiting.current = { ...part, ...waiting.current };
        setState("failed");
        if (error) notify(plainError(error.message, "Couldn't save the quote"), { label: "Retry", run: () => void flush() });
        else notify("Quote already sent or deleted by a team member", { label: "Reload", run: reload });
        return false;
      }
      onSaved(part);
      if (!Object.keys(waiting.current).length) setState("saved");
      return true;
    });
    return line.current;
  }
  const latest = useRef(flush);
  useEffect(() => {
    latest.current = flush;
  });
  useEffect(() => {
    const leave = () => void latest.current();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      // The next screen may have loaded before this save landed, so it looks again.
      const late = Object.keys(waiting.current).length > 0;
      void latest.current().then((ok) => ok && late && announceChange());
    };
  }, []);

  function patch(part: Partial<Draft>) {
    setQ((now) => ({ ...now, ...part }));
    setMissing("");
    waiting.current = { ...waiting.current, ...part };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), PAUSE);
  }
  const setLines = (lines: Line[]) => patch({ lines });
  const paper = usePaper(q, data);
  const contract = useContract({ ...q, companies: { ...q.companies, contacts: people } }, { ...data, signer: signerNow });
  const signer = people.find((p) => p.id === q.contact_id);
  const today = todayIn(ws.timezone);

  async function send() {
    if (sending) return;
    const deal = contractBlocked(contract.picked, signerNow);
    const why = blocked(q, signer?.email, today, data.stripe, Boolean(q.companies.billing?.failed_on)) ?? deal;
    if (why) {
      setMissing(why);
      setPart(why === deal ? "contract" : "pricing");
      setSide("edit");
      return;
    }
    setSending(true);
    if ((await flush()) && (await attempt(() => sb.rpc("quote_send", { p_id: first.id }), "Couldn't send it"))) onSent(q, signer);
    setSending(false);
  }
  async function remove() {
    if (!(await askConfirm(`Delete quote ${q.number}?`, { ok: "Delete", danger: true }))) return;
    waiting.current = {};
    if (await attempt(() => sb.from("quotes").delete().eq("id", first.id).select("id"), "Couldn't delete it")) router.push("/quotes");
  }

  return (
    <Page
      back={back}
      icon={<FileIcon size={14} />}
      title={`Quote ${q.number}`}
      badge={<Badge>Draft</Badge>}
      flush
      actions={
        <>
          <span role="status" className="text-[12px] text-faint">
            {{ "": "", saving: "Saving", saved: "Saved", failed: "Not saved" }[state]}
          </span>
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
        <div className={`min-h-0 overflow-y-auto px-4 py-6 md:px-8 md:py-8 ${side === "edit" ? "" : "hidden lg:block"}`}>
          <div className={`${COLUMN} space-y-8`}>
            {missing ? <ErrorNote message={missing} /> : null}
            {missing === NO_STRIPE && ws.role === "owner" ? (
              <Button variant="ghost" className="!mt-3" onClick={() => router.push("/settings/payments")}>
                <LinkIcon size={14} /> Stripe settings
              </Button>
            ) : null}
            <div>
              <textarea aria-label="Title" placeholder="Quote title" rows={1} maxLength={200} className={`${quiet} -mx-2 block !w-[calc(100%+16px)] resize-none field-sizing-content !text-[22px] leading-[1.3] font-semibold wrap-anywhere`} value={q.title} onChange={(e) => patch({ title: e.target.value.replace(/\s*\n\s*/g, " ") })} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
              <textarea aria-label="Introduction" placeholder="Introduction" rows={1} maxLength={4000} className={`${quiet} -mx-2 mt-1 block !w-[calc(100%+16px)] resize-none field-sizing-content leading-relaxed`} value={q.intro} onChange={(e) => patch({ intro: e.target.value })} />
              <div className="mt-4 space-y-0.5">
                <Property icon={<Building />} label="Client">
                  <button type="button" onClick={() => router.push(`/clients/${q.company_id}`)} className={`${quiet} wrap-anywhere`}>
                    {q.companies.name}
                  </button>
                </Property>
                <Property icon={<Signature />} label="Signatory">
                  {people.some((p) => p.email) ? (
                    <span className="flex items-center gap-1">
                      <Select className={quiet} ariaLabel="Signatory" placeholder="None" value={q.contact_id ?? ""} onChange={(v) => patch({ contact_id: v })} options={people.filter((p) => p.email).map((p) => ({ value: p.id, label: p.name, hint: p.email! }))} />
                      <IconButton label="New person" align="end" onClick={() => setAdding(true)}>
                        <UserPlus size={15} />
                      </IconButton>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setAdding(true)} className={`${quiet} flex items-center gap-1.5 text-muted`}>
                      <UserPlus size={14} /> New person
                    </button>
                  )}
                </Property>
              </div>
            </div>
            <Segmented<Part> value={part} onChange={setPart} options={[{ value: "proposal", label: "Proposal", icon: <Presentation /> }, { value: "pricing", label: "Pricing", icon: <Dollar /> }, { value: "contract", label: "Contract", icon: <ScrollText /> }]} />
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
              <ContractPart q={q} data={data} signer={signerNow} setSigner={setSignerNow} patch={patch} />
            ) : (
              <>
                {(["month", "once"] as const).map((every) => (
                  <QuoteLines key={every} every={every} lines={q.lines} currency={q.currency} taxBp={q.tax_bp} services={data.services} setLines={setLines} onSavedService={reload} />
                ))}
                <Terms q={q} patch={patch} today={today} />
              </>
            )}
          </div>
        </div>
        <div className={`min-h-0 overflow-y-auto border-line bg-canvas px-4 py-6 md:px-8 md:py-8 lg:border-l ${side === "preview" ? "" : "hidden lg:block"}`}>
          <div className={part === "pricing" ? COLUMN : "mx-auto w-full max-w-[760px]"}>
            <p className="label-mono mb-3 hidden items-center gap-1.5 lg:flex">
              <Eye size={14} /> Preview
            </p>
            <Branded look={data.look}>
              {part === "proposal" ? (
                q.proposal.length ? <SlideStack slides={q.proposal} d={deckOf(q, data, ws.name, today)} open={slide} onOpen={setSlide} /> : <Empty compact figure="format" title="No proposal" />
              ) : part === "contract" ? (
                (contract.view ?? <Empty compact figure="padlock" title="No contract" />)
              ) : (
                <QuotePaper q={paper} />
              )}
            </Branded>
          </div>
        </div>
      </div>
      {adding ? (
        <NewRecord
          type="person"
          client={q.companies}
          onClose={() => setAdding(false)}
          onMade={async (made) => {
            setAdding(false);
            const { data: p } = await sb.from("contacts").select("id, name, email").eq("id", made).single();
            if (!p) return;
            setPeople((now) => [...now, p as Person]);
            if (p.email) patch({ contact_id: p.id });
            else notify(`Email address missing for ${p.name}`);
          }}
        />
      ) : null}
    </Page>
  );
}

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

/** Which contract goes with the quote. Its words and fields are edited under Contracts. */
function ContractPart({ q, data, signer, setSigner, patch }: { q: Full; data: Loaded; signer: Signer | null; setSigner: (s: Signer) => void; patch: (p: Partial<Draft>) => void }) {
  const { ws } = useApp();
  const router = useRouter();
  const admin = ws.role !== "member";
  const picked = data.contracts.find((k) => k.id === q.contract_id);
  const why = contractBlocked(picked, signer);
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
            <Select className={quiet} ariaLabel="Contract template" value={q.contract_id ?? ""} onChange={(v) => patch({ contract_id: v || null })} options={[{ value: "", label: "None" }, ...data.contracts.map((k) => ({ value: k.id, label: k.name, hint: k.file_id ? "PDF" : undefined }))]} />
          </Property>
        </div>
        {why && why !== NO_SIGNER ? <div className="mt-3"><ErrorNote message={why} /></div> : null}
      </Section>
      {picked ? (
        <Section icon={<Signature />} label="Agency signature">
          <AgencySigner signer={signer} onSaved={setSigner} />
        </Section>
      ) : null}
    </div>
  );
}

function Terms({ q, patch, today }: { q: Full; patch: (p: Partial<Draft>) => void; today: string }) {
  const [tax, setTax] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const date = useRef<HTMLButtonElement>(null);
  return (
    <Section icon={<Sliders />} label="Terms">
      <div className="mt-1 space-y-0.5">
        <Property icon={<CalendarCheck />} label="Billing start">
          <Select<Starts> className={quiet} ariaLabel="Billing start" value={q.starts} onChange={(starts) => patch({ starts })} options={(["sign", "first"] as const).map((v) => ({ value: v, label: startWords(v) }))} />
        </Property>
        <Property icon={<Hourglass />} label="Minimum term">
          <Select className={quiet} ariaLabel="Minimum term" value={q.min_months} onChange={(min_months) => patch({ min_months })} options={TERMS} />
        </Property>
        <Property icon={<CalendarClock />} label="Expiry date">
          <button ref={date} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={quiet}>
            {q.expires_on ? <span className={q.expires_on < today ? "text-danger" : ""}>{fmtDay(q.expires_on, { year: true })}</span> : `${OPEN_DAYS} days after sending`}
          </button>
          {open ? (
            <DateMenu
              anchor={date}
              label="Expiry date"
              value={q.expires_on}
              onPick={(d) => {
                patch({ expires_on: d ? d.slice(0, 10) : null });
                setOpen(false);
              }}
              onClose={() => setOpen(false)}
              onTab={() => setOpen(false)}
            />
          ) : null}
        </Property>
        <Property icon={<Percent />} label="Tax" error={tax !== null && toBp(tax) === null ? "Number from 0 to 100" : undefined}>
          <input
            aria-label="Tax"
            inputMode="decimal"
            placeholder="0%"
            className={`${quiet} tabular-nums`}
            value={tax ?? (q.tax_bp ? `${fromBp(q.tax_bp)}%` : "")}
            onFocus={() => setTax(q.tax_bp ? fromBp(q.tax_bp) : "")}
            onChange={(e) => {
              setTax(e.target.value);
              const bp = toBp(e.target.value);
              if (bp !== null) patch({ tax_bp: bp });
            }}
            onBlur={() => setTax(null)}
          />
        </Property>
      </div>
    </Section>
  );
}

// After it's sent --------------------------------------------------------------------------------------------------------

function LinkDialog({ q, person, onClose }: { q: Quote; person?: Person; onClose: () => void }) {
  const { ws } = useApp();
  const emailed = useMail();
  const link = quoteLink(q.token);
  const first = person?.name.split(" ")[0] ?? "";
  const mail = `mailto:${encodeURIComponent(person?.email ?? "")}?subject=${encodeURIComponent(`${q.title} from ${ws.name}`)}&body=${encodeURIComponent(`Hi ${first},\n\nPlease find your quote here:\n${link}\n\nKind regards,\n${ws.name}`)}`;
  return (
    <Modal
      title={emailed ? "Quote sent" : "Quote link"}
      onClose={onClose}
      submit
      footer={
        emailed ? (
          <>
            <Button variant="ghost" onClick={() => void copyLink(q.token)}>
              <LinkIcon size={14} /> Copy link
            </Button>
            <Button onClick={onClose}>
              <Check size={14} /> Done
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => window.location.assign(mail)}>
              <Mail size={14} /> Draft email
            </Button>
            <Button onClick={() => void copyLink(q.token)}>
              <LinkIcon size={14} /> Copy link
            </Button>
          </>
        )
      }
    >
      <div className="space-y-0.5">
        <Property icon={<User />} label="Recipient">
          <span className="wrap-anywhere">{person?.name ?? q.title}</span>
        </Property>
        {person?.email ? (
          <Property icon={<Mail />} label="Email">
            <span className="wrap-anywhere">{person.email}</span>
          </Property>
        ) : null}
        <Property icon={<LinkIcon />} label="Link">
          <span className="py-1.5 wrap-anywhere text-muted select-all">{link}</span>
        </Property>
      </div>
    </Modal>
  );
}

async function copyLink(token: string) {
  try {
    await navigator.clipboard.writeText(quoteLink(token));
    notify("Link copied");
  } catch {
    notify("Couldn't copy the link", { label: "Retry", run: () => void copyLink(token) });
  }
}

/** What an email about a quote is called in its history. */
const EMAIL: Record<string, string> = { quote: "Quote", quote_reminder: "Reminder", quote_unpaid: "Payment reminder", quote_paid: "Signed copy", quote_failed: "Failed payment notice", receipt: "Receipt" };

function SentQuote({ q, data, back, reload, duplicate }: Shared) {
  const { sb, ws } = useApp();
  const canMail = useMail();
  const router = useRouter();
  const status = statusOf(q, todayIn(ws.timezone));
  const paper = usePaper(q, data);
  const contract = useContract(q, data);
  const [busy, setBusy] = useState(false);
  const live = status === "sent" || status === "viewed";
  const run = async (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    if (await what()) reload();
    setBusy(false);
  };
  const edit = async () => {
    if (live && !(await askConfirm("Quote revision", { body: "The client link is unavailable until the quote is sent again.", ok: "Edit quote" }))) return;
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
  const emails = q.emails.filter((e) => e.state !== "skipped" && !e.kind.startsWith("team_")).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const last = emails.at(-1);
  const lost = open && last && ["failed", "bounced"].includes(last.state) ? last : null;
  const steps = [
    { at: q.created_at, text: "Created", icon: <FileIcon /> },
    { at: q.sent_at, text: "Sent", icon: <Send /> },
    { at: q.viewed_at, text: "Viewed", icon: <Eye /> },
    { at: q.declined_at, text: "Declined", icon: <X /> },
    { at: q.signed_at, text: "Signed", icon: <Signature /> },
    { at: q.payments.length ? q.paid_at : null, text: q.payments.some((p) => p.state === "processing") ? "Payment submitted" : "Paid", icon: <CreditCard /> },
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
              ...(live || q.status === "signed" ? [{ label: "Client page", icon: <ExternalLink size={14} />, onClick: () => void window.open(quoteLink(q.token), "_blank", "noopener") }] : []),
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
            <Button onClick={() => void copyLink(q.token)}>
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
      <div className="min-h-full bg-canvas px-4 py-6 md:p-8">
        {lost ? (
          <section role="alert" aria-label="Undelivered email" className="mx-auto mb-6 flex max-w-[1080px] flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-danger-soft px-4 py-3">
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
        <div className="mx-auto grid max-w-[1080px] gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10">
          <aside className="space-y-8 lg:order-2">
            {q.status === "signed" ? <PaymentPart q={q} /> : null}
            {q.signature ? (
              <Section icon={<Signature />} label="Signature">
                <Facts rows={[[<User key="n" />, q.signature.name], [<Mail key="e" />, q.signature.email], [<Calendar key="d" />, when(q.signed_at!)], [<Globe key="i" />, q.signature.ip]]} />
              </Section>
            ) : null}
            {q.status === "declined" ? (
              <Section icon={<Message />} label="Decline reason">
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere text-body">{q.decline_reason ?? "Not provided"}</p>
              </Section>
            ) : null}
            <Section icon={<History />} label="Activity">
              <Facts rows={steps.map((s) => [s.icon, s.text, s.at])} />
            </Section>
          </aside>
          <Branded look={data.look}>
            <div className="min-w-0 space-y-6">
              <SlideStack slides={q.proposal} d={deckOf(q, data, ws.name, todayIn(ws.timezone))} />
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
  const router = useRouter();
  const last = [...q.pay_attempts].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const by = [...q.payments].sort((a, b) => b.paid_at.localeCompare(a.paid_at));
  // One a bank refused only counts when nothing came after it.
  const p = by.find((x) => x.state === "paid" || x.state === "processing") ?? by[0];
  const lost = p && (p.state === "failed" || p.state === "returned") ? p : null;
  const rows: [React.ReactNode, string | null][] = q.paid_at
    ? [[<Dollar key="a" />, p ? formatMoney(p.amount, p.currency) : "Payment method saved"], [<MethodIcon key="c" kind={p?.kind} />, p?.last4 ? cardWords(p) : null], [<CircleAlert key="f" />, lost ? (lost.failure ?? paymentState(lost)[0]) : null],
        [<Hourglass key="w" />, p?.state === "processing" ? `Processing, expected ${fmtDay(p.expected_on, { year: true })}` : null], [<Calendar key="d" />, fmtDay(q.paid_at, { year: true })]]
    : [[<Hourglass key="s" />, "Payment pending"], [<CircleAlert key="f" />, lost?.failure ?? last?.failure ?? null], [<CalendarClock key="u" />, `Payment period until ${fmtDay(q.pay_by, { year: true })}`]];
  return (
    <Section icon={<CreditCard />} label="Payment">
      <Facts rows={rows} />
      {q.paid_at ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button variant="ghost" onClick={() => router.push(`/clients/${q.company_id}/billing`)}>
            <Receipt size={14} /> Client billing
          </Button>
        </div>
      ) : null}
    </Section>
  );
}

/** Short lines with an icon each, and how long ago on the right when there's a time. */
const Facts = ({ rows }: { rows: [React.ReactNode, string | null, string?][] }) => (
  <ul className="mt-1">
    {rows.map(([icon, text, at], i) =>
      text ? (
        <li key={i} className="flex min-h-8 items-center gap-2 [&_svg]:size-4 [&_svg]:text-faint">
          {icon}
          <span className="min-w-0 flex-1 wrap-anywhere"><Soft text={text} /></span>
          {at ? <span className="text-muted" title={when(at)}>{timeAgo(at)}</span> : null}
        </li>
      ) : null,
    )}
  </ul>
);
