"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Branded } from "../Branded";
import { ContractView, NOBODY } from "../ContractView";
import { askConfirm } from "../Dialogs";
import { ArrowRight, Copy, FileIcon, MoreHorizontal, Palette, Plus, Presentation, ScrollText, Signature, Star, Templates, Trash, Upload } from "../Icons";
import { PdfPages } from "../PdfPages";
import { Menu } from "../RecordBits";
import type { RecordName } from "../Records";
import { SlideView, type Deck } from "../Slides";
import { StylePicker, Thumb } from "../StylePicker";
import { Badge, Button, Empty, ErrorNote, Loading, must, Page, Section, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { readBrand, type Brand, type Style } from "@/lib/brand";
import { fillWords, SAMPLE } from "@/lib/contracts/words";
import type { Contract, Sent, Signer } from "@/lib/contracts/place";
import { uploadContract } from "@/lib/contracts/upload";
import { fmtDay } from "@/lib/format";
import { copySlides, newSlide, planName, starter, type Slide } from "@/lib/proposal";
import { statusOf, todayIn, type Saved } from "@/lib/quotes";
import { plainError } from "@/lib/retry";
import { readProfile } from "@/lib/setup";
import { AgencySigner } from "./AgencySigner";
import { attempt, NewQuote, STATUS } from "./quoteBits";

// Proposals and Contracts: the ones clients have, the templates they start from, and the style they're drawn in.

export type Kind = "proposals" | "contracts";
export const CONTRACT = "id, name, body, file_id, pages, fields, is_default";
type Proposal = { id: string; name: string; slides: Slide[]; is_default: boolean };
type Sale = { id: string; number: number; title: string; status: Saved; expires_on: string | null; paid_at: string | null; sent_at: string | null; signed_at: string | null; created_at: string; contract_id: string | null; contract: Omit<Sent, "values" | "filled"> | null; companies: RecordName };
type Loaded<T> = { templates: T[]; sales: Sale[]; brand: Brand; plain: boolean; logo: string | null; signer: Signer | null };
const SHOWN = 50;

function useDocuments<T>(kind: Kind) {
  const { sb, ws } = useApp();
  return useLoad(
    async (): Promise<Loaded<T>> => {
      const quotes = sb.from("quotes").select("id, number, title, status, expires_on, paid_at, sent_at, signed_at, created_at, contract_id, contract, companies(id, name)").eq("workspace_id", ws.id);
      const [t, q, w] = await Promise.all([
        sb.from(kind).select(kind === "proposals" ? "id, name, slides, is_default" : CONTRACT).eq("workspace_id", ws.id).order("created_at"),
        (kind === "proposals" ? quotes.neq("proposal", "[]") : quotes.or("contract_id.not.is.null,contract.not.is.null")).order("number", { ascending: false }).limit(SHOWN),
        sb.from("workspaces").select("signer, brand, logo").eq("id", ws.id).single(),
      ]);
      const own = must(w) as { signer: Signer | null; brand: object; logo: string | null };
      return { templates: must(t) as unknown as T[], sales: must(q) as unknown as Sale[], brand: readBrand(own.brand), plain: !Object.keys(own.brand).length, logo: own.logo, signer: own.signer };
    },
    `${ws.id}:${kind}`,
    `scr:${ws.id}:${kind}`,
  );
}

/** What both pages share: adding, copying and deleting templates, the style, and the list of client documents. */
function useActions<T extends { id: string; name: string; is_default: boolean }>(kind: Kind, list: ReturnType<typeof useDocuments<T>>) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const open = (id: string) => router.push(`/${kind}/${id}`);
  async function make(row: object) {
    const made = await attempt(() => sb.from(kind).insert({ workspace_id: ws.id, is_default: !list.data?.templates.length, ...row }).select("id").single(), "Couldn't create it");
    if (made) open((made.data as { id: string }).id);
  }
  async function style(value: Style) {
    const was = list.data!.brand;
    const set = (brand: Brand) => list.set((d) => (d ? { ...d, brand, plain: false } : d));
    set({ ...was, style: value });
    if (!(await attempt(() => sb.from("workspaces").update({ brand: { ...was, style: value } }).eq("id", ws.id).select("id")))) set(was);
  }
  const menu = (t: T, copy: object) => (
    <Menu
      label={`${t.name} actions`}
      icon={<MoreHorizontal size={16} />}
      items={[
        { label: t.is_default ? "Remove as default" : "Set as default", icon: <Star size={14} />, onClick: () => void attempt(() => sb.from(kind).update({ is_default: !t.is_default }).eq("id", t.id).select("id")).then((ok) => ok && list.reload()) },
        { label: "Duplicate", icon: <Copy size={14} />, onClick: () => void make({ ...copy, name: `${t.name} copy`.slice(0, 200), is_default: false }) },
        {
          label: "Delete",
          icon: <Trash size={14} />,
          danger: true,
          onClick: () =>
            void askConfirm(`Delete “${t.name}”?`, { body: "Sent quotes are not affected.", ok: "Delete", danger: true }).then(async (ok) => {
              if (ok && (await attempt(() => sb.from(kind).delete().eq("id", t.id).select("id"), "Couldn't delete it"))) list.reload();
            }),
        },
      ]}
    />
  );
  return { open, make, style, menu };
}

/** Templates as small pictures of themselves. */
function Gallery({ label, items }: { label: string; items: { id: string; name: string; is_default: boolean; note: string; thumb: React.ReactNode; menu: React.ReactNode; open: () => void }[] }) {
  return (
    <ul aria-label={label} className="mt-3 grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((t) => (
        <li key={t.id} className="min-w-0">
          <button type="button" aria-label={t.name} onClick={t.open} className="block w-full rounded-lg outline-offset-2 transition-transform duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-[0.99] hover:outline-2 hover:outline-line-strong">{t.thumb}</button>
          <div className="mt-2 flex items-start gap-1">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium"><span className="min-w-0 wrap-anywhere">{t.name}</span>{t.is_default ? <Badge tone="brand">Default</Badge> : null}</p>
              <p className="text-muted">{t.note}</p>
            </div>
            {t.menu}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The documents clients have, newest first. */
function Sales({ kind, sales, names }: { kind: Kind; sales: Sale[]; names: Map<string, string> }) {
  const { ws } = useApp();
  const router = useRouter();
  const today = todayIn(ws.timezone);
  return (
    <>
      <ul aria-label={`Client ${kind}`} className="mt-1 divide-y divide-line-light">
        {sales.map((q) => {
          const s = STATUS[statusOf(q, today)];
          const title = kind === "contracts" ? (q.contract?.name ?? names.get(q.contract_id ?? "") ?? "Service agreement") : q.title || "Untitled";
          return (
            <li key={q.id} className="py-0.5">
              <button type="button" onClick={() => router.push(`/quotes/${q.id}?part=${kind === "contracts" ? "contract" : "proposal"}`)} className="-mx-2 flex min-h-11 w-[calc(100%+16px)] flex-wrap items-center gap-x-3 gap-y-0.5 rounded-md px-2 py-1.5 text-left hover:bg-hover">
                <span className="flex text-faint">{kind === "contracts" ? <ScrollText size={16} /> : <Presentation size={16} />}</span>
                <span className="min-w-0 flex-1 basis-48 wrap-anywhere"><span className="font-medium">{q.companies.name}</span> <span className="block text-muted">{title}</span></span>
                <Badge tone={s.tone}>{s.label}</Badge>
                <span className="w-24 text-right text-muted tabular-nums">{fmtDay(q.signed_at ?? q.sent_at ?? q.created_at)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {sales.length === SHOWN ? <Button variant="plain" className="mt-2" onClick={() => router.push("/quotes")}>All quotes <ArrowRight size={14} /></Button> : null}
    </>
  );
}

const WIDE = "mx-auto w-full max-w-[960px] space-y-10 py-2";
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function ProposalsScreen() {
  const { ws } = useApp();
  const router = useRouter();
  const admin = ws.role !== "member";
  const list = useDocuments<Proposal>("proposals");
  const act = useActions("proposals", list);
  const [adding, setAdding] = useState(false);
  const d = list.data;
  const focus = readProfile(ws.profile).focus;
  const deck: Deck = { agency: ws.name, logo: d?.logo ?? null, client: "Client name", title: "", date: fmtDay(todayIn(ws.timezone), { year: true }), lines: [], taxBp: 0, currency: ws.currency };
  const first = (slides: Slide[]) => slides[0] ?? newSlide("cover");
  const chosen = d?.templates.find((t) => t.is_default) ?? d?.templates[0];
  const cover = { ...first(chosen?.slides ?? []), heading: first(chosen?.slides ?? []).heading || planName(focus) };
  return (
    <Page icon={<Presentation size={14} />} title="Proposals" actions={<Button onClick={() => setAdding(true)}><Plus size={14} /> New proposal</Button>}>
      <div className={WIDE}>
        {list.error ? <ErrorNote message={list.error} /> : null}
        {!d ? list.error ? null : <Loading /> : (
          <>
            {d.sales.length ? <Section icon={<FileIcon />} label="Client proposals"><Sales kind="proposals" sales={d.sales} names={new Map()} /></Section> : null}
            <Section icon={<Templates />} label="Templates" count={d.templates.length} actions={admin ? <Button variant="plain" onClick={() => void act.make({ name: planName(focus), slides: starter(d.brand.about, focus) })}><Plus size={14} /> New template</Button> : null}>
              {d.templates.length ? (
                <Gallery label="Proposal templates" items={d.templates.map((t) => ({ ...t, note: count(t.slides.length, "slide"), open: () => act.open(t.id), menu: admin ? act.menu(t, { slides: copySlides(t.slides) }) : null, thumb: <Thumb><Branded look={d.plain ? null : d.brand}><SlideView s={{ ...first(t.slides), heading: first(t.slides).heading || t.name }} d={deck} n={1} of={t.slides.length} /></Branded></Thumb> }))} />
              ) : <Empty compact figure="format" title="No templates yet" />}
            </Section>
            <Section icon={<Palette />} label="Style">
              <StylePicker look={d.brand} onPick={admin ? (s) => void act.style(s) : undefined}><SlideView s={cover} d={deck} n={1} of={1} /></StylePicker>
            </Section>
          </>
        )}
      </div>
      {adding ? <NewQuote noun="proposal" onClose={() => setAdding(false)} onMade={(id) => router.push(`/quotes/${id}?part=proposal`)} /> : null}
    </Page>
  );
}

export function ContractsScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const admin = ws.role !== "member";
  const list = useDocuments<Contract>("contracts");
  const act = useActions("contracts", list);
  const [adding, setAdding] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const d = list.data;
  async function upload(f: File | undefined) {
    if (!f || busy) return;
    setBusy(true);
    try {
      await act.make(await uploadContract(sb, ws, f));
    } catch (e) {
      notify(plainError(e instanceof Error ? e.message : "", "Upload failed"));
    }
    setBusy(false);
  }
  const values = { ...SAMPLE, agency: ws.name };
  const paper = (k: Pick<Contract, "name" | "body">) => <ContractView c={{ name: k.name, signer: d!.signer ?? undefined, values, filled: {} }} terms={fillWords(k.body, values)} me={NOBODY} load={async () => null} agency={ws.name} logo={d!.logo} />;
  const written = d?.templates.find((k) => !k.file_id && k.is_default) ?? d?.templates.find((k) => !k.file_id);
  return (
    <Page icon={<ScrollText size={14} />} title="Contracts" actions={<Button onClick={() => setAdding(true)}><Plus size={14} /> New contract</Button>}>
      <div className={WIDE}>
        {list.error ? <ErrorNote message={list.error} /> : null}
        {!d ? list.error ? null : <Loading /> : (
          <>
            {d.sales.length ? <Section icon={<FileIcon />} label="Client contracts"><Sales kind="contracts" sales={d.sales} names={new Map(d.templates.map((k) => [k.id, k.name]))} /></Section> : null}
            <Section
              icon={<Templates />}
              label="Templates"
              count={d.templates.length}
              actions={
                admin ? (
                  <>
                    <input ref={file} type="file" accept="application/pdf,.pdf" aria-label="Contract PDF" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
                    <Button variant="plain" busy={busy} onClick={() => file.current?.click()}><Upload size={14} /> Upload PDF</Button>
                    <Button variant="plain" onClick={() => void act.make({ name: "Service agreement" })}><Plus size={14} /> New template</Button>
                  </>
                ) : null
              }
            >
              {d.templates.length ? (
                <Gallery
                  label="Contract templates"
                  items={d.templates.map((k) => ({
                    ...k,
                    note: k.file_id ? `PDF, ${count(k.pages.length, "page")}` : "Text",
                    open: () => act.open(k.id),
                    menu: admin ? act.menu(k, { body: k.body, file_id: k.file_id, pages: k.pages, fields: k.fields }) : null,
                    thumb: k.file_id && k.pages[0] ? (
                      <Thumb width={k.pages[0].width} ratio="4 / 3"><PdfPages id={k.file_id} load={async () => (await sb.from("files").select("data").eq("id", k.file_id!).single()).data?.data as string | null} sizes={k.pages.slice(0, 1)} /></Thumb>
                    ) : (
                      <Thumb width={760} ratio="4 / 3"><Branded look={d.plain ? null : d.brand}>{paper(k)}</Branded></Thumb>
                    ),
                  }))}
                />
              ) : <Empty compact figure="padlock" title="No templates yet" />}
            </Section>
            <Section icon={<Signature />} label="Agency signature">
              <AgencySigner signer={d.signer} onSaved={(signer) => list.set((x) => (x ? { ...x, signer } : x))} />
            </Section>
            <Section icon={<Palette />} label="Style">
              <StylePicker look={d.brand} ratio="4 / 3" onPick={admin ? (s) => void act.style(s) : undefined}>{paper(written ?? { name: "Service agreement", body: "" })}</StylePicker>
            </Section>
          </>
        )}
      </div>
      {adding ? <NewQuote noun="contract" onClose={() => setAdding(false)} onMade={(id) => router.push(`/quotes/${id}?part=contract`)} /> : null}
    </Page>
  );
}
