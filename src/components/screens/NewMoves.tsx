"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Branded } from "../Branded";
import { useMail } from "../Db";
import { askConfirm } from "../Dialogs";
import { ArrowRight, Building, Check, CircleAlert, Download, Eye, Pencil, Plus, Send, SheetIcon, Sliders, Upload, Users } from "../Icons";
import { MovePaper } from "../MovePaper";
import { Modal } from "../Overlay";
import { allRows } from "../Records";
import { Select, selectField } from "../Select";
import { Badge, Button, Checkbox, CompanyLogo, Empty, ErrorNote, IconButton, Loading, Page, Search, Section, Segmented, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
import { readBrand, type Look } from "@/lib/brand";
import { toCsv } from "@/lib/csv";
import { decodeText } from "@/lib/decodeText";
import { dayFirst, fmtDay } from "@/lib/format";
import { asLines, drafts, FIELD, FIELDS, MAX_FILE, monthlyOf, MOST_CLIENTS, nextOn, problemOf, readSheet, readText, readXlsx, rowOf, type Draft, type Field, type Sheet } from "@/lib/moves";
import type { Move } from "@/lib/openQuote";
import { NO_STRIPE, todayIn } from "@/lib/quotes";
import { MoveEditor, StopField, TaxField } from "./moveBits";
import { attempt } from "./quoteBits";

type Known = { name: string; billing: { status: string } | null; moves: { closed_at: string | null; quotes: { paid_at: string | null } | null }[] };
type Loaded = { known: Map<string, string | null>; logo: string | null; look: Look | null; stripe: boolean };
const NEEDED: Field[] = ["client", "email", "service", "price", "day"];
const blank = (key: string): Draft => ({ key, client: "", person: "", email: "", on: null, items: [] });
const clients = (n: number) => `${n} ${n === 1 ? "client" : "clients"}`;

/** Brings in clients who already pay the agency somewhere else: a sheet, a look at every row, and one page for each client. */
export function NewMoves() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const rec = useLoad(async (): Promise<Loaded> => {
    const [known, w, s] = await Promise.all([
      allRows<Known>((a, b) => sb.from("companies").select("name, billing(status), moves(closed_at, quotes(paid_at))").eq("workspace_id", ws.id).order("id").range(a, b) as never),
      sb.from("workspaces").select("logo, brand").eq("id", ws.id).single(),
      sb.from("stripe_accounts").select("charges_enabled").eq("workspace_id", ws.id).maybeSingle(),
    ]);
    const error = w.error ?? s.error;
    if (error) throw new Error(error.message);
    const why = (k: Known) => (k.billing && k.billing.status !== "ended" ? "Monthly billing already active" : k.moves.some((m) => !m.closed_at && !m.quotes?.paid_at) ? "Already invited" : null);
    return { known: new Map(known.map((k) => [k.name.trim().toLowerCase(), why(k)])), logo: w.data!.logo, look: Object.keys(w.data!.brand as object).length ? readBrand(w.data!.brand) : null, stripe: Boolean(s.data?.charges_enabled) };
  }, `${ws.id}:moving`);
  const back = [{ label: "Clients", onClick: () => router.push("/clients") }, { label: "Moved clients", onClick: () => router.push("/clients/moves") }];
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [own, setOwn] = useState(false);
  if (ws.role === "member" || !rec.data)
    return (
      <Page icon={<Users size={14} />} title="Move clients in" crumbs={back}>
        {ws.role === "member" ? <Empty title="Owner or admin access required" /> : rec.error ? <ErrorNote message={rec.error} /> : <Loading />}
      </Page>
    );
  if (!sheet && !own) return <Start crumbs={back} stripe={rec.data.stripe} onSheet={setSheet} onOwn={() => setOwn(true)} />;
  return <Review sheet={sheet} data={rec.data} crumbs={back} reload={rec.reload} onBack={() => { setSheet(null); setOwn(false); }} />;
}

type Crumbs = { label: string; onClick: () => void }[];
const SAMPLE = [["Harbor Law", "Dana Reyes", "dana@harborlaw.com", "Marketing retainer", "$1,800.00", "Jan 15"], ["", "", "", "Google Ads", "$900.00", ""], ["Blue Fern Yoga", "Ira Fox", "ira@bluefern.co", "Social media", "$650.00", "Jan 3"]];

/** Where the clients come from: a file, copied cells, or typed in. */
function Start({ crumbs, stripe, onSheet, onOwn }: { crumbs: Crumbs; stripe: boolean; onSheet: (s: Sheet) => void; onOwn: () => void }) {
  const { ws } = useApp();
  const pick = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  const read = { today: todayIn(ws.timezone), currency: ws.currency, dayFirst: dayFirst() };
  function take(grid: string[][]) {
    const s = readSheet(grid, read);
    if (!s.rows.length) return setError("No clients found in this file");
    if (drafts(s, read).length > MOST_CLIENTS) return setError(`Up to ${MOST_CLIENTS} clients at a time`);
    setError("");
    onSheet(s);
  }
  async function open(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_FILE) return setError("File above 5 MB");
    const bytes = new Uint8Array(await file.arrayBuffer());
    // An Excel workbook is a zip, whatever it's called. The older kind isn't.
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    try {
      if (!zip && (bytes[0] === 0xd0 || !/\.(csv|tsv|txt)$/i.test(file.name))) return setError("CSV or XLSX file required");
      take(zip ? readXlsx(bytes) : readText(decodeText(bytes)));
    } catch {
      setError("This file can't be read. Please save it as CSV and try again.");
    }
  }
  const latest = useRef(take);
  useEffect(() => {
    latest.current = take;
  });
  // Copied cells land anywhere on the page.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable]")) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!/[\t\n,;]/.test(text)) return;
      e.preventDefault();
      latest.current(readText(text));
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, []);
  function template() {
    const url = URL.createObjectURL(new Blob(["\uFEFF" + toCsv([FIELDS.map((f) => FIELD[f])])], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "clients.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <Page icon={<Users size={14} />} title="Move clients in" crumbs={crumbs}>
      <div className="mx-auto max-w-[760px] space-y-5 pb-10">
        {stripe ? null : <NoStripe />}
        <section
          aria-label="Client sheet"
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
          onDrop={(e) => { e.preventDefault(); setOver(false); void open(e.dataTransfer.files[0]); }}
          className={`overflow-hidden rounded-xl bg-panel transition-shadow duration-[var(--duration-fast)] ${over ? "shadow-focus" : "shadow-card"}`}
        >
          {/* The columns a sheet needs, drawn as one. */}
          <div aria-hidden className="overflow-hidden border-b border-line bg-canvas px-4 pt-5 sm:px-8 sm:pt-8">
            <div className="min-w-[620px] overflow-hidden rounded-t-lg border border-b-0 border-line bg-panel text-[12px]">
              <div className="grid grid-cols-[1.15fr_1fr_1.5fr_1.1fr_1fr_0.95fr] border-b border-line bg-canvas font-medium text-muted">
                {FIELDS.map((f) => <span key={f} className="truncate border-r border-line-light px-2.5 py-2 last:border-r-0">{FIELD[f]}</span>)}
              </div>
              {SAMPLE.map((r, i) => (
                <div key={i} className="grid grid-cols-[1.15fr_1fr_1.5fr_1.1fr_1fr_0.95fr] border-b border-line-light text-body last:border-b-0">
                  {r.map((c, n) => <span key={n} className={`min-h-8 truncate border-r border-line-light px-2.5 py-2 last:border-r-0 ${n === 4 ? "text-right tabular-nums" : ""}`}>{c}</span>)}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col items-center px-5 py-8 text-center sm:py-10">
            <span className="flex size-10 items-center justify-center rounded-full bg-hover text-muted"><SheetIcon size={18} /></span>
            <h2 className="mt-3 text-[16px] font-semibold">{over ? "Drop to add the file" : "Client spreadsheet"}</h2>
            <p className="mt-1 text-pretty text-muted">Excel or CSV. Copied cells can be pasted here.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button onClick={() => pick.current?.click()}>
                <Upload size={14} /> Choose file
              </Button>
              <Button variant="ghost" onClick={onOwn}>
                <Plus size={14} /> Enter manually
              </Button>
            </div>
            {error ? <div className="mt-4"><ErrorNote message={error} /></div> : null}
          </div>
          <input ref={pick} type="file" accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Client file" className="hidden" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} />
        </section>
        <div className="flex justify-center">
          <Button variant="plain" onClick={template}>
            <Download size={14} /> Download template
          </Button>
        </div>
      </div>
    </Page>
  );
}

const NoStripe = () => (
  <p role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-warning-soft px-4 py-3">
    <CircleAlert size={16} className="text-warning" /> <span className="min-w-0 flex-1 basis-44 font-medium">{NO_STRIPE}</span>
    <Link href="/settings/payments" className="flex items-center gap-1 font-medium hover:underline">Payment settings <ArrowRight size={14} /></Link>
  </p>
);

type Shown = { d: Draft; why: string | null; /** Nothing on this page can fix it. */ shut: boolean; total: number; old: boolean };

function Review({ sheet, data, crumbs, reload, onBack }: { sheet: Sheet | null; data: Loaded; crumbs: Crumbs; reload: () => void; onBack: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const emailed = useMail();
  const today = todayIn(ws.timezone);
  const read = { today, currency: ws.currency, dayFirst: dayFirst() };
  const [map, setMap] = useState(sheet?.map ?? null);
  const [list, setList] = useState<Draft[]>(() => (sheet ? drafts(sheet, read) : []));
  const [off, setOff] = useState<Set<string>>(new Set());
  const [stop, setStop] = useState<Move["stop"]>("agency");
  const [tax, setTax] = useState(0);
  const [show, setShow] = useState<"all" | "fix">("all");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<Draft | null>(() => (sheet ? null : { ...blank("n0"), on: nextOn(today, 1) }));
  const [seen, setSeen] = useState<Draft | null>(null);
  const [columns, setColumns] = useState(() => Boolean(sheet && NEEDED.some((f) => sheet.map[f] < 0)));
  const [busy, setBusy] = useState(false);
  // One id for one press, so a second try after a lost answer can't invite anyone twice.
  const [id, setId] = useState(() => crypto.randomUUID());

  // A name and an address each belong to one client.
  const count = new Map<string, number>();
  for (const d of list) for (const k of [`name ${d.client.trim().toLowerCase()}`, `email ${d.email.trim().toLowerCase()}`]) count.set(k, (count.get(k) ?? 0) + 1);
  const twice = (k: string) => (count.get(k) ?? 0) > 1;
  const all = list.map((d): Shown => {
    const name = d.client.trim().toLowerCase();
    const shut = data.known.get(name) ?? null;
    return { d, shut: Boolean(shut), old: data.known.has(name), why: shut ?? problemOf(d, tax, today, ws.currency)?.why ?? (twice(`name ${name}`) ? "Same client twice" : twice(`email ${d.email.trim().toLowerCase()}`) ? "Same email address twice" : null), total: monthlyOf(d.items, tax) };
  });
  const ready = all.filter((x) => !x.why && !off.has(x.d.key));
  const wrong = all.filter((x) => x.why && !x.shut);
  const rows = all.filter((x) => (show === "all" || x.why) && `${x.d.client} ${x.d.person} ${x.d.email}`.toLowerCase().includes(find.trim().toLowerCase()));
  const sum = ready.reduce((n, x) => n + x.total, 0);
  const good = rows.filter((x) => !x.why);
  const every = good.length > 0 && good.every((x) => !off.has(x.d.key));
  const set = (keys: string[], on: boolean) => setOff((was) => { const n = new Set(was); for (const k of keys) if (on) n.delete(k); else n.add(k); return n; });
  const after = (key: string) => { const i = wrong.findIndex((x) => x.d.key === key); return wrong[i + 1] ?? wrong.find((x) => x.d.key !== key) ?? null; };

  function keep(d: Draft, then?: Draft | null) {
    setList((was) => (was.some((x) => x.key === d.key) ? was.map((x) => (x.key === d.key ? d : x)) : [...was, d]));
    setOpen(then ?? null);
  }
  function remap(f: Field, c: number) {
    if (!sheet || !map) return;
    // A column holds one thing.
    const next = { ...map, [f]: c };
    for (const o of FIELDS) if (o !== f && c >= 0 && next[o] === c) next[o] = -1;
    setMap(next);
    setList(drafts({ ...sheet, map: next }, read));
    setOff(new Set());
  }
  async function send() {
    if (busy || !ready.length || !data.stripe) return;
    if (!(await askConfirm(`Invite ${clients(ready.length)}?`, { body: emailed ? "Each client receives an email with their own page. Nobody is charged without their confirmation." : "Each client gets their own page. Nobody is charged without their confirmation.", ok: "Send invitations" }))) return;
    setBusy(true);
    const done = await attempt(() => sb.rpc("moves_send", { p_id: id, p_ws: ws.id, p_stop: stop, p_rows: ready.map((x) => rowOf(x.d, tax)) }), "Couldn't send the invitations");
    setBusy(false);
    if (!done) return;
    const { made, left } = done.data as { made: number; left: { row: number; name: string; why: string }[] };
    if (!left.length) {
      notify(`${clients(made)} invited`);
      return router.push("/clients/moves");
    }
    // Those that went are off this list, and the rest stay with their reason.
    notify(`${clients(made)} invited. Not included: ${left.slice(0, 3).map((x) => `${x.name} (${x.why.toLowerCase()})`).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}`);
    const kept = new Set(left.map((x) => ready[x.row]!.d.key));
    const gone = new Set(ready.filter((x) => !kept.has(x.d.key)).map((x) => x.d.key));
    setList((was) => was.filter((x) => !gone.has(x.key)));
    setId(crypto.randomUUID());
    reload();
  }
  // Until every needed column is known, each row would only repeat what the columns already say.
  const missing = Boolean(map && NEEDED.some((f) => map[f] < 0));
  const names = sheet ? Array.from({ length: Math.max(0, ...sheet.rows.map((r) => r.length), sheet.head?.length ?? 0) }, (_, i) => sheet.head?.[i]?.trim() || `Column ${i + 1}`) : [];
  const add = () => setOpen({ ...blank(`n${crypto.randomUUID().slice(0, 8)}`), on: nextOn(today, 1) });

  return (
    <Page icon={<Users size={14} />} title="Move clients in" crumbs={crumbs} actions={<Button variant="ghost" onClick={onBack}><Upload size={14} /> Another file</Button>}>
      <div className="flex min-h-full flex-col">
      <div className="mx-auto w-full max-w-[960px] space-y-7 pb-16">
        {data.stripe ? null : <NoStripe />}
        <div className="grid grid-cols-2 gap-4 sm:max-w-[460px]">
          <StopField value={stop} onChange={setStop} />
          <TaxField bp={tax} onChange={setTax} />
        </div>
        {sheet && map ? (
          <Section icon={<Sliders />} label="Columns" actions={<Button variant="plain" aria-expanded={columns} disabled={missing} onClick={() => setColumns(!columns)}>{columns ? <Check size={14} /> : <Pencil size={14} />} {columns ? "Done" : "Edit"}</Button>}>
            {columns ? (
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {FIELDS.map((f) => (
                  <label key={f} className="min-w-0">
                    <span className={`mb-1 block text-[12px] ${map[f] < 0 && NEEDED.includes(f) ? "text-danger" : "text-muted"}`}>{FIELD[f]}</span>
                    <Select<number> className={selectField} ariaLabel={`Column for ${FIELD[f].toLowerCase()}`} value={map[f]} onChange={(c) => remap(f, c)} options={[{ value: -1, label: "None" }, ...names.map((n, i) => ({ value: i, label: n }))]} />
                    <span className="mt-1 block truncate text-[12px] text-faint">{(map[f] >= 0 && sheet.rows.find((r) => r[map[f]]?.trim())?.[map[f]]) || (NEEDED.includes(f) ? "Column required" : "Optional")}</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted">
                {FIELDS.filter((f) => map[f] >= 0).map((f) => <span key={f} className="flex items-center gap-1.5"><Check size={13} className="text-success" /> {FIELD[f]}</span>)}
              </p>
            )}
          </Section>
        ) : null}
        {missing ? null : <Section icon={<Building />} label="Clients" count={all.length} actions={<>
          {all.length > 8 ? <span className="w-40 max-sm:w-full"><Search value={find} onChange={setFind} placeholder="Client name" label="Find a client" /></span> : null}
          {wrong.length || show === "fix" ? <Segmented<"all" | "fix"> value={show} onChange={setShow} options={[{ value: "all", label: "All" }, { value: "fix", label: "To review", count: all.filter((x) => x.why).length }]} /> : null}
          <Button variant="ghost" onClick={add}><Plus size={14} /> Client</Button>
        </>}>
          {rows.length ? (
            <>
              <div className="mt-1 flex min-h-9 items-center gap-3 border-b border-line text-muted">
                <Checkbox label={every ? "Exclude all" : "Include all"} disabled={!good.length} checked={every} indeterminate={!every && good.some((x) => !off.has(x.d.key))} onChange={() => set(good.map((x) => x.d.key), !every)} />
                <span className="flex-1">{ready.length} of {all.length} included</span>
              </div>
              <ul className="divide-y divide-line-light">
                {rows.map((x) => <Row key={x.d.key} x={x} on={!x.why && !off.has(x.d.key)} onToggle={(v) => set([x.d.key], v)} onOpen={() => setOpen(x.d)} onPreview={() => setSeen(x.d)} />)}
              </ul>
            </>
          ) : (
            <Empty compact title={find ? "No matching clients" : show === "fix" ? "Nothing left to review" : "No clients added"} />
          )}
        </Section>}
      </div>
      {/* Stays in sight: what pressing the button will do. */}
      <div className="sticky -bottom-4 z-10 mt-auto -mx-(--gutter) -mb-4 border-t border-line bg-panel px-(--gutter) py-3 md:-bottom-6 md:-mb-6">
        <div className="mx-auto flex max-w-[960px] flex-wrap items-center gap-x-6 gap-y-2">
          <p aria-live="polite" className="flex min-w-0 flex-1 basis-28 flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="font-medium">{clients(ready.length)}</span>
            <span className="text-muted tabular-nums">{formatMoney(sum, ws.currency)}/mo</span>
            {missing ? <span className="text-danger">Columns required</span> : wrong.length ? <span className="text-danger">{wrong.length} to review</span> : null}
          </p>
          <Button busy={busy} disabled={!ready.length || !data.stripe} onClick={() => void send()}>
            <Send size={14} /> Send invitations
          </Button>
        </div>
      </div>
      </div>
      {open ? (
        <MoveEditor
          key={open.key}
          first={open}
          taxBp={tax}
          title={list.some((x) => x.key === open.key) ? "Client details" : "New client"}
          ok={wrong.some((x) => x.d.key === open.key) && after(open.key) ? <>Save and next <ArrowRight size={14} /></> : "Save"}
          more={list.some((x) => x.key === open.key) ? <Button variant="plain" className="mr-auto text-danger" onClick={() => { setList((was) => was.filter((x) => x.key !== open.key)); setOpen(null); }}>Remove</Button> : null}
          onSave={(d) => keep(d, wrong.some((x) => x.d.key === d.key) ? after(d.key)?.d : null)}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {seen ? (
        <Modal title="Client page" wide onClose={() => setSeen(null)} footer={<Button onClick={() => setSeen(null)}>Done</Button>}>
          <Branded look={data.look}>
            <MovePaper q={{ agency: ws.name, logo: data.logo, client: seen.client, lines: asLines(seen.items), tax_bp: tax, currency: ws.currency }} move={{ on: seen.on ?? today, stop }} />
          </Branded>
        </Modal>
      ) : null}
    </Page>
  );
}

/** One client as they'll be invited, or what's missing. */
function Row({ x: { d, why, shut, total, old }, on, onToggle, onOpen, onPreview }: { x: Shown; on: boolean; onToggle: (v: boolean) => void; onOpen: () => void; onPreview: () => void }) {
  const { ws } = useApp();
  const name = d.client.trim() || "No name";
  return (
    <li className={`grid grid-cols-[auto_24px_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-2.5 transition-opacity duration-[var(--duration-fast)] md:grid-cols-[auto_24px_minmax(0,1.25fr)_minmax(0,1fr)_104px_96px_64px] md:items-center ${on || why ? "" : "opacity-55"}`}>
      <Checkbox className="max-md:mt-0.5" label={`Include ${name}`} checked={on} disabled={Boolean(why)} onChange={onToggle} />
      <CompanyLogo name={name} size={24} />
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2">
          <span className={`font-medium wrap-anywhere ${d.client.trim() ? "" : "text-faint"}`}>{name}</span>
          {old && !shut ? <Badge>Existing client</Badge> : null}
        </span>
        <span className="flex flex-wrap gap-x-2 text-[12px] wrap-anywhere text-muted">{d.person ? <span className="min-w-0">{d.person}</span> : null}{d.email ? <span className="min-w-0">{d.email}</span> : null}{d.person || d.email ? null : "No contact"}</span>
        {why ? <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-danger"><CircleAlert size={13} /> {why}</span> : null}
      </span>
      <span className="min-w-0 text-muted wrap-anywhere max-md:order-1 max-md:col-span-2 max-md:col-start-3">{d.items.map((i) => i.name).filter(Boolean).join(", ") || <span className="text-faint">No service</span>}</span>
      <span className="text-muted max-md:order-2 max-md:col-start-3">
        {d.on ? fmtDay(d.on, { year: true }) : <span className="text-faint">No date</span>}
        {d.was ? <span className="block text-[12px] text-faint">After {fmtDay(d.was)}</span> : null}
      </span>
      <span className="text-right font-medium tabular-nums max-md:col-start-4 max-md:row-start-1">{formatMoney(total, ws.currency)}</span>
      <span className="flex justify-end max-md:order-3 max-md:col-start-4">
        {why ? null : <IconButton label={`Client page of ${name}`} onClick={onPreview}><Eye size={15} /></IconButton>}
        {shut ? null : <IconButton label={`Edit ${name}`} onClick={onOpen}><Pencil size={15} /></IconButton>}
      </span>
    </li>
  );
}
