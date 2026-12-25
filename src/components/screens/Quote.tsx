"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DateMenu, MENU, MENU_ROW } from "../CellPicker";
import { askConfirm } from "../Dialogs";
import { Floating } from "../Floating";
import { ArrowDown, ArrowUp, Bookmark, Building, Calendar, Copy, Download, ExternalLink, Eye, FileIcon, LinkIcon, Mail, MoreHorizontal, Pencil, Plus, Send, Trash, UserPlus } from "../Icons";
import { Modal } from "../Overlay";
import { downloadPdf, QuotePaper } from "../QuotePaper";
import { Menu } from "../RecordBits";
import { Select, selectField } from "../Select";
import { announceChange, Badge, Button, CardHead, Empty, ErrorNote, Field, IconButton, Input, Loading, Page, Panel, Segmented, Switch, TextArea, timeAgo, useApp, useLoad, when } from "../ui";
import { notify } from "../Undo";
import { formatMoney, fromMinor, toMinor } from "@/lib/books/money";
import { fmtDay } from "@/lib/format";
import { plainError, withRetry } from "@/lib/retry";
import { addDays, blocked, box, fromBp, MAX_LINES, MAX_QTY, MOST, newLine, OPEN_DAYS, statusOf, toBp, todayIn, type Every, type Line, type Starts } from "@/lib/quotes";
import { attempt, makeQuote, QUOTE, quoteLink, STATUS, type Quote } from "./quoteBits";
import { NewRecord } from "./shared";

type Person = { id: string; name: string; email: string | null };
type Full = Quote & { companies: { id: string; name: string; contacts: Person[] } };
type Service = { id: string; name: string; description: string; price: number; every: Every };
type Loaded = { quote: Full | null; logo: string | null; agreement: string; services: Service[] };
/** How long after the last key a draft is saved. */
const PAUSE = 600;

/** One quote: an editor with the client's page beside it while it's a draft, and the page with what happened after. */
export function QuoteScreen({ id }: { id: string }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const rec = useLoad(
    async (): Promise<Loaded> => {
      const [q, w, s] = await Promise.all([
        sb.from("quotes").select(`${QUOTE}, companies(id, name, contacts!contacts_company_fkey(id, name, email))`).eq("id", id).eq("workspace_id", ws.id).maybeSingle(),
        sb.from("workspaces").select("logo, agreement").eq("id", ws.id).single(),
        sb.from("services").select("id, name, description, price, every").eq("workspace_id", ws.id).order("created_at"),
      ]);
      const error = q.error ?? w.error ?? s.error;
      if (error) throw new Error(error.message);
      return { quote: q.data as unknown as Full | null, logo: w.data!.logo, agreement: w.data!.agreement, services: s.data as Service[] };
    },
    `quote:${id}`,
    `scr:${ws.id}:quote:${id}`,
  );
  const back = { label: "Quotes", onClick: () => router.push("/quotes") };
  const data = rec.data;
  if (!data?.quote)
    return (
      <Page icon={<FileIcon size={14} />} title={data ? "Not found" : ""} back={back}>
        {rec.error ? <ErrorNote message={rec.error} /> : data ? <Empty figure="query" title="This quote isn't here" action={<Button onClick={back.onClick}>See all quotes</Button>} /> : <Loading shape="record" />}
      </Page>
    );
  const q = data.quote;
  const shared = {
    data,
    back,
    reload: rec.reload,
    duplicate: async () => {
      const made = await makeQuote(sb, ws, q.company_id, q);
      if (made) router.push(`/quotes/${made}`);
    },
  };
  // A new version, or a send, starts the screen again from what's saved.
  if (q.status === "draft") return <Editor key={`${q.id}:${q.version}`} {...shared} q={q} onSaved={(next) => rec.set((d) => (d ? { ...d, quote: { ...d.quote!, ...next } } : d))} />;
  return <SentQuote key={`${q.id}:${q.version}`} {...shared} q={q} />;
}

type Shared = { data: Loaded; back: { label: string; onClick: () => void }; reload: () => void; duplicate: () => void; q: Full };

function usePaper(q: Full, data: Loaded) {
  const { ws } = useApp();
  return { ...q, agency: ws.name, logo: data.logo, client: q.companies.name, expires_on: q.expires_on ?? addDays(todayIn(ws.timezone), OPEN_DAYS) };
}

const COLUMN = "mx-auto w-full max-w-[640px]";

// The draft ------------------------------------------------------------------------------------------------------------

type Draft = Pick<Full, "contact_id" | "title" | "intro" | "lines" | "tax_bp" | "starts" | "min_months" | "expires_on">;

function Editor({ q: first, data, back, reload, duplicate, onSaved }: Shared & { onSaved: (d: Partial<Full>) => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const [q, setQ] = useState(first);
  const [people, setPeople] = useState(first.companies.contacts);
  const [side, setSide] = useState<"edit" | "preview">("edit");
  const [state, setState] = useState<"" | "saving" | "saved" | "failed">("");
  const [missing, setMissing] = useState("");
  const [link, setLink] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(false);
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
        else notify("This quote was sent or deleted by a teammate", { label: "Reload", run: reload });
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
  const signer = people.find((p) => p.id === q.contact_id);
  const today = todayIn(ws.timezone);

  async function send() {
    if (sending) return;
    const why = blocked(q, signer?.email, today);
    if (why) {
      setMissing(why);
      setSide("edit");
      return;
    }
    setSending(true);
    if ((await flush()) && (await attempt(() => sb.rpc("quote_send", { p_id: first.id }), "Couldn't send it"))) setLink(true);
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
        <Segmented value={side} onChange={setSide} options={[{ value: "edit", label: "Edit" }, { value: "preview", label: "Preview" }]} />
      </div>
      <div className="lg:grid lg:h-full lg:grid-cols-2">
        <div className={`min-h-0 overflow-y-auto p-4 md:p-6 ${side === "edit" ? "" : "hidden lg:block"}`}>
          <div className={`${COLUMN} space-y-4`}>
            {missing ? <ErrorNote message={missing} /> : null}
            <Panel className="space-y-4 p-4">
              <Field label="Client" row>
                <button type="button" onClick={() => router.push(`/clients/${q.company_id}`)} className="flex min-h-8 items-center gap-1.5 text-left font-medium wrap-anywhere hover:underline">
                  <Building size={14} className="shrink-0 text-faint" /> {q.companies.name}
                </button>
              </Field>
              <Field label="Who signs" row>
                <div className="flex items-center gap-2">
                  {people.some((p) => p.email) ? (
                    <>
                      <Select className={`${selectField} min-w-0 flex-1`} ariaLabel="Who signs" placeholder="Pick a person" value={q.contact_id ?? ""} onChange={(v) => patch({ contact_id: v })} options={people.filter((p) => p.email).map((p) => ({ value: p.id, label: p.name, hint: p.email! }))} />
                      <IconButton label="Add a person" align="end" onClick={() => setAdding(true)}>
                        <UserPlus size={15} />
                      </IconButton>
                    </>
                  ) : (
                    <Button variant="ghost" onClick={() => setAdding(true)}>
                      <UserPlus size={14} /> Add a person with an email
                    </Button>
                  )}
                </div>
              </Field>
              <Field label="Title" row>
                <Input aria-label="Title" maxLength={200} placeholder="SEO retainer" value={q.title} onChange={(e) => patch({ title: e.target.value })} />
              </Field>
              <Field label="Introduction">
                <TextArea aria-label="Introduction" rows={3} maxLength={4000} className="field-sizing-content min-h-20" value={q.intro} onChange={(e) => patch({ intro: e.target.value })} />
              </Field>
            </Panel>
            <LinesCard title="Billed every month" every="month" q={q} services={data.services} setLines={setLines} onSavedService={reload} />
            <LinesCard title="Billed once" every="once" q={q} services={data.services} setLines={setLines} onSavedService={reload} />
            <Terms q={q} patch={patch} today={today} />
            {data.agreement.trim() ? null : (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-canvas px-4 py-3 text-muted">
                <span className="min-w-0 flex-1">No service agreement yet, so your client signs only the quote.</span>
                {ws.role === "member" ? null : (
                  <button type="button" className="font-medium text-ink hover:underline" onClick={() => router.push("/settings")}>
                    Add one
                  </button>
                )}
              </p>
            )}
          </div>
        </div>
        <div className={`min-h-0 overflow-y-auto border-line bg-canvas p-4 md:p-6 lg:border-l ${side === "preview" ? "" : "hidden lg:block"}`}>
          <div className={COLUMN}>
            <p className="label-mono mb-3 flex items-center gap-1.5">
              <Eye size={14} /> What your client sees
            </p>
            <QuotePaper q={paper} />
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
            else notify(`${p.name} has no email yet`);
          }}
        />
      ) : null}
      {link ? <LinkDialog q={q} person={signer} onClose={reload} /> : null}
    </Page>
  );
}

/** Money typed in the agency's currency, kept in cents. It tidies itself when you leave the box. */
export function MoneyInput({ value, currency, label, onChange }: { value: number; currency: string; label: string; onChange: (cents: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const typed = text === null ? value : toMinor(text || "0", currency);
  const bad = typed === null || typed < 0 || typed > MOST;
  const sign = new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((p) => p.type === "currency")?.value ?? currency;
  return (
    <span className="relative block">
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-faint">{sign}</span>
      <Input
        aria-label={label}
        aria-invalid={bad || undefined}
        title={bad ? `Up to ${formatMoney(MOST, currency)}` : undefined}
        inputMode="decimal"
        placeholder={fromMinor(0, currency)}
        style={{ paddingLeft: 14 + sign.length * 8 }}
        className="text-right tabular-nums"
        value={text ?? (value ? fromMinor(value, currency) : "")}
        onChange={(e) => {
          setText(e.target.value);
          const n = toMinor(e.target.value || "0", currency);
          if (n !== null && n >= 0 && n <= MOST) onChange(n);
        }}
        onBlur={() => setText(null)}
      />
    </span>
  );
}

function LinesCard({ title, every, q, services, setLines, onSavedService }: { title: string; every: Every; q: Full; services: Service[]; setLines: (l: Line[]) => void; onSavedService: () => void }) {
  const mine = q.lines.filter((l) => l.every === every);
  const sum = box(q.lines, every, q.tax_bp);
  const money = (n: number) => formatMoney(n, q.currency);
  // The line just added takes the cursor.
  const [fresh, setFresh] = useState("");
  const change = (id: string, part: Partial<Line>) => setLines(q.lines.map((l) => (l.id === id ? { ...l, ...part } : l)));
  const move = (id: string, by: number) => {
    const other = mine[mine.findIndex((l) => l.id === id) + by]!;
    const me = q.lines.find((l) => l.id === id)!;
    setLines(q.lines.map((l) => (l.id === id ? other : l.id === other.id ? me : l)));
  };
  const add = (from?: Service) => {
    const made = newLine(every, from ? { name: from.name, description: from.description, price: from.price } : {});
    setFresh(made.id);
    setLines([...q.lines, made]);
  };
  return (
    <Panel>
      <section aria-label={title}>
        <CardHead label={title} />
        <ul>
          {mine.map((l, i) => (
            <LineRow key={l.id} line={l} currency={q.currency} focus={fresh === l.id} up={i > 0 ? () => move(l.id, -1) : undefined} down={i < mine.length - 1 ? () => move(l.id, 1) : undefined} change={(part) => change(l.id, part)} remove={() => setLines(q.lines.filter((x) => x.id !== l.id))} known={services.some((s) => s.name === l.name.trim() && s.every === every)} onSavedService={onSavedService} />
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <AddService services={services.filter((s) => s.every === every)} currency={q.currency} disabled={q.lines.length >= MAX_LINES} onAdd={add} />
          {mine.length ? (
            <p className="ml-auto flex flex-wrap items-baseline justify-end gap-x-3 tabular-nums">
              {sum.tax ? <span className="text-muted">{money(sum.tax)} tax</span> : null}
              <span className="text-[15px] font-semibold">
                {money(sum.total)}
                {every === "month" ? "/mo" : ""}
              </span>
            </p>
          ) : null}
        </div>
      </section>
    </Panel>
  );
}

function LineRow({ line: l, currency, focus, up, down, change, remove, known, onSavedService }: { line: Line; currency: string; focus: boolean; up?: () => void; down?: () => void; change: (part: Partial<Line>) => void; remove: () => void; known: boolean; onSavedService: () => void }) {
  const { sb, ws } = useApp();
  const [more, setMore] = useState(Boolean(l.description));
  const [qty, setQty] = useState<string | null>(null);
  async function keep() {
    if (await attempt(() => sb.from("services").insert({ workspace_id: ws.id, name: l.name.trim(), description: l.description, price: l.price, every: l.every }).select("id"), "Couldn't save the service")) {
      notify(`Saved ${l.name.trim()} to your services`);
      onSavedService();
    }
  }
  return (
    <li className="space-y-2.5 border-b border-line px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input autoFocus={focus} aria-label="Service" placeholder="Service" maxLength={200} className="min-w-40 flex-[1_1_160px] font-medium" value={l.name} onChange={(e) => change({ name: e.target.value })} />
        <span className="ml-auto flex items-center gap-2">
          <Input
            aria-label="Quantity"
            inputMode="numeric"
            className="!w-12 text-center tabular-nums"
            aria-invalid={qty !== null && !(Number(qty) >= 1 && Number(qty) <= MAX_QTY) ? true : undefined}
            value={qty ?? l.qty}
            onChange={(e) => {
              const text = e.target.value.replace(/\D/g, "").slice(0, 4);
              setQty(text);
              if (Number(text) >= 1) change({ qty: Number(text) });
            }}
            onBlur={() => setQty(null)}
          />
          <span aria-hidden className="text-faint">×</span>
          <span className="w-32">
            <MoneyInput label="Price" value={l.price} currency={currency} onChange={(price) => change({ price })} />
          </span>
          <Menu
            label={`More for ${l.name || "this service"}`}
            icon={<MoreHorizontal size={15} />}
            items={[
              ...(up ? [{ label: "Move up", icon: <ArrowUp size={14} />, onClick: up }] : []),
              ...(down ? [{ label: "Move down", icon: <ArrowDown size={14} />, onClick: down }] : []),
              ...(ws.role !== "member" && l.name.trim() && l.price && !known ? [{ label: "Save to services", icon: <Bookmark size={14} />, onClick: () => void keep() }] : []),
              { label: "Remove", icon: <Trash size={14} />, danger: true, onClick: remove },
            ]}
          />
        </span>
      </div>
      {more ? <TextArea aria-label="What's included" placeholder="What's included" rows={2} maxLength={4000} className="field-sizing-content" value={l.description} onChange={(e) => change({ description: e.target.value })} /> : null}
      <div className="flex min-h-6 flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-2 text-muted">
          <Switch label={`${l.name || "This service"} is optional`} on={l.optional} onChange={(optional) => change({ optional, picked: false })} /> Optional
        </span>
        {more ? null : (
          <button type="button" className="text-muted hover:text-ink" onClick={() => setMore(true)}>
            Add what&apos;s included
          </button>
        )}
      </div>
    </li>
  );
}

/** Adds one of the agency's services, or an empty line. With no services saved yet it adds the empty line at once. */
function AddService({ services, currency, disabled, onAdd }: { services: Service[]; currency: string; disabled: boolean; onAdd: (s?: Service) => void }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLSpanElement>(null);
  const pick = (s?: Service) => {
    setOpen(false);
    onAdd(s);
  };
  return (
    <span ref={at}>
      <Button variant="ghost" disabled={disabled} aria-haspopup={services.length ? "menu" : undefined} aria-expanded={services.length ? open : undefined} onClick={() => (services.length ? setOpen(!open) : pick())}>
        <Plus size={14} /> Add a service
      </Button>
      {open ? (
        <Floating anchor={at} onClose={() => setOpen(false)} role="menu" aria-label="Add a service" maxHeight={320} className={`${MENU} min-w-56`}>
          {services.map((s) => (
            <button key={s.id} type="button" role="menuitem" onClick={() => pick(s)} className={`${MENU_ROW} hover:bg-hover`}>
              <span className="min-w-0 flex-1 wrap-anywhere">{s.name}</span>
              <span className="shrink-0 text-muted tabular-nums">{formatMoney(s.price, currency)}</span>
            </button>
          ))}
          <button type="button" role="menuitem" onClick={() => pick()} className={`${MENU_ROW} mt-1 border-t border-line hover:bg-hover`}>
            <Plus size={14} className="text-faint" /> Something new
          </button>
        </Floating>
      ) : null}
    </span>
  );
}

function Terms({ q, patch, today }: { q: Full; patch: (p: Partial<Draft>) => void; today: string }) {
  const [tax, setTax] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const date = useRef<HTMLButtonElement>(null);
  return (
    <Panel className="space-y-4 p-4">
      <Field label="First charge" row>
        <Segmented<Starts> value={q.starts} onChange={(starts) => patch({ starts })} options={[{ value: "sign", label: "When they sign" }, { value: "first", label: "On the 1st" }]} />
      </Field>
      <Field label="Shortest stay" row>
        <Segmented value={String(q.min_months)} onChange={(m) => patch({ min_months: Number(m) })} options={[{ value: "0", label: "None" }, { value: "3", label: "3 months" }, { value: "6", label: "6 months" }, { value: "12", label: "12 months" }]} />
      </Field>
      <Field label="Tax" row error={tax !== null && toBp(tax) === null ? "A number from 0 to 100" : undefined}>
        <span className="flex items-center gap-2">
          <Input
            aria-label="Tax"
            inputMode="decimal"
            placeholder="0"
            className="!w-20 text-right tabular-nums"
            value={tax ?? (q.tax_bp ? fromBp(q.tax_bp) : "")}
            onChange={(e) => {
              setTax(e.target.value);
              const bp = toBp(e.target.value);
              if (bp !== null) patch({ tax_bp: bp });
            }}
            onBlur={() => setTax(null)}
          />
          <span className="text-muted">%</span>
        </span>
      </Field>
      <Field label="Good until" row>
        <button ref={date} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="flex min-h-8 w-full items-center gap-2 rounded-md bg-panel px-2.5 text-left shadow-input hover:shadow-outline-hover">
          <Calendar size={14} className="shrink-0 text-faint" />
          {q.expires_on ? <span className={q.expires_on < today ? "text-danger" : ""}>{fmtDay(q.expires_on, { year: true })}</span> : `${OPEN_DAYS} days after you send it`}
        </button>
        {open ? (
          <DateMenu
            anchor={date}
            label="Good until"
            value={q.expires_on}
            onPick={(d) => {
              patch({ expires_on: d ? d.slice(0, 10) : null });
              setOpen(false);
            }}
            onClose={() => setOpen(false)}
            onTab={() => setOpen(false)}
          />
        ) : null}
      </Field>
    </Panel>
  );
}

// After it's sent --------------------------------------------------------------------------------------------------------

function LinkDialog({ q, person, onClose }: { q: Quote; person?: Person; onClose: () => void }) {
  const { ws } = useApp();
  const link = quoteLink(q.token);
  const first = person?.name.split(" ")[0] ?? "";
  const mail = `mailto:${encodeURIComponent(person?.email ?? "")}?subject=${encodeURIComponent(`${q.title} from ${ws.name}`)}&body=${encodeURIComponent(`Hi ${first},\n\nHere's your quote. You can read and sign it here:\n${link}\n\n${ws.name}`)}`;
  return (
    <Modal
      title="Your quote is ready"
      onClose={onClose}
      submit
      footer={
        <>
          <Button variant="ghost" onClick={() => window.location.assign(mail)}>
            <Mail size={14} /> Write the email
          </Button>
          <Button onClick={() => void copyLink(q.token)}>
            <LinkIcon size={14} /> Copy link
          </Button>
        </>
      }
    >
      <Field label={person ? `Send this link to ${person.name}` : "Send this link to your client"}>
        <p className="rounded-md bg-canvas px-2.5 py-2 text-[12px] wrap-anywhere text-muted select-all">{link}</p>
      </Field>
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

function SentQuote({ q, data, back, reload, duplicate }: Shared) {
  const { sb, ws } = useApp();
  const status = statusOf(q, todayIn(ws.timezone));
  const paper = usePaper(q, data);
  const [busy, setBusy] = useState(false);
  const live = status === "sent" || status === "viewed";
  const run = async (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    if (await what()) reload();
    setBusy(false);
  };
  const edit = async () => {
    if (live && !(await askConfirm("Change this quote?", { body: "The link stays the same. Your client can't open it until you send it again.", ok: "Change it" }))) return;
    await run(() => attempt(() => sb.rpc("quote_reopen", { p_id: q.id }), "Couldn't open it for changes"));
  };
  const extend = () => run(async () => {
    const r = await attempt(() => sb.rpc("quote_extend", { p_id: q.id }), "Couldn't give it more time");
    if (r) notify(`Good until ${fmtDay(r.data as string, { year: true })}`);
    return r;
  });
  const pdf = () => downloadPdf(q.token);
  const steps = [
    { at: q.created_at, text: "Made" },
    { at: q.sent_at, text: "Sent" },
    { at: q.viewed_at, text: "Opened" },
    { at: q.declined_at, text: "Declined" },
    { at: q.signed_at, text: "Signed" },
  ].filter((s): s is { at: string; text: string } => Boolean(s.at));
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
              ...(live || status === "signed" ? [{ label: "Open client's page", icon: <ExternalLink size={14} />, onClick: () => void window.open(quoteLink(q.token), "_blank", "noopener") }] : []),
              ...(live ? [{ label: "Download PDF", icon: <Download size={14} />, onClick: pdf }, { label: "14 more days", icon: <Calendar size={14} />, onClick: () => void extend() }] : []),
              { label: "Duplicate", icon: <Copy size={14} />, onClick: duplicate },
            ]}
          />
          {status === "signed" ? (
            <Button onClick={pdf}>
              <Download size={14} /> Download PDF
            </Button>
          ) : (
            <Button variant={status === "declined" ? "primary" : "ghost"} busy={busy && status === "declined"} onClick={() => void edit()}>
              <Pencil size={14} /> {status === "declined" ? "Change and send again" : "Edit"}
            </Button>
          )}
          {live ? (
            <Button onClick={() => void copyLink(q.token)}>
              <LinkIcon size={14} /> Copy link
            </Button>
          ) : null}
          {status === "expired" ? (
            <Button busy={busy} onClick={() => void extend()}>
              Give 14 more days
            </Button>
          ) : null}
        </>
      }
    >
      <div className="min-h-full bg-canvas p-4 md:p-6">
        <div className="mx-auto grid max-w-[1000px] gap-4 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-6">
          <aside className="space-y-4 lg:order-2">
            {q.signature ? (
              <Panel className="p-4">
                <p className="label-mono">Signed by</p>
                <p className="mt-1 text-[18px] font-semibold wrap-anywhere">{q.signature.name}</p>
                {q.signature.email ? <p className="wrap-anywhere text-muted">{q.signature.email}</p> : null}
                <p className="mt-2 text-muted">{when(q.signed_at!)}</p>
                {q.signature.ip ? <p className="text-muted">From {q.signature.ip}</p> : null}
              </Panel>
            ) : null}
            {q.status === "declined" ? (
              <Panel className="p-4">
                <p className="label-mono">Why they said no</p>
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{q.decline_reason ?? "They didn't say"}</p>
              </Panel>
            ) : null}
            <Panel>
              <CardHead label="History" />
              <ol className="px-4 py-2">
                {steps.map((s) => (
                  <li key={s.text} className="flex justify-between gap-3 py-1.5">
                    <span>{s.text}</span>
                    <span className="text-muted" title={when(s.at)}>{timeAgo(s.at)}</span>
                  </li>
                ))}
              </ol>
            </Panel>
          </aside>
          <QuotePaper q={paper} signed={q.status === "signed"} />
        </div>
      </div>
    </Page>
  );
}
