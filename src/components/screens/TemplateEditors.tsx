"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Branded } from "../Branded";
import { ContractView, NOBODY } from "../ContractView";
import { ContractWriter } from "../ContractWriter";
import { FieldPlacer } from "../FieldPlacer";
import { AlignLeft, Eye, Pencil, Plus, Presentation, ScrollText, Shapes, Sliders, Sparkles } from "../Icons";
import { Select } from "../Select";
import { ProposalEditor, SlideStack } from "../ProposalEditor";
import type { Deck } from "../Slides";
import { Badge, Button, Empty, ErrorNote, Loading, Page, Property, quiet, Section, Segmented, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { SAVE_WORDS, useAutosave } from "@/lib/autosave";
import { readBrand, type Look } from "@/lib/brand";
import type { Contract, Signer } from "@/lib/contracts/place";
import { fillWords, SAMPLE } from "@/lib/contracts/words";
import { fmtDay } from "@/lib/format";
import type { Slide } from "@/lib/proposal";
import { STAGE, STAGES, type Stage } from "@/lib/starters";
import { newLine, todayIn, type Line } from "@/lib/quotes";
import { plainError, withRetry } from "@/lib/retry";
import { CONTRACT, type Kind } from "./Documents";

// The editors behind Proposals and Contracts: a proposal's slides, a written contract, or the fields on a contract PDF.

type Own = { logo: string | null; look: Look | null; signer: Signer | null; lines: Line[] };

function useTemplate<T>(kind: Kind, id: string, columns: string) {
  const { sb, ws } = useApp();
  return useLoad(
    async (): Promise<{ row: T | null; own: Own }> => {
      const [r, w, s] = await Promise.all([
        sb.from(kind).select(columns).eq("id", id).eq("workspace_id", ws.id).maybeSingle(),
        sb.from("workspaces").select("logo, brand, signer").eq("id", ws.id).single(),
        sb.from("services").select("name, description, price, every").eq("workspace_id", ws.id).order("created_at").limit(6),
      ]);
      const error = r.error ?? w.error ?? s.error;
      if (error) throw new Error(error.message);
      return { row: r.data as T | null, own: { logo: w.data!.logo, look: Object.keys((w.data!.brand ?? {}) as object).length ? readBrand(w.data!.brand) : null, signer: w.data!.signer as Signer | null, lines: (s.data as Line[]).map((l) => newLine(l.every, l)) } };
    },
    `template:${id}`,
  );
}

/** Saves a template's changes as they're made. */
function useSaved<T extends object>(kind: Kind, id: string) {
  const { sb } = useApp();
  return useAutosave<T>(async (part) => {
    const { data, error } = await withRetry(() => sb.from(kind).update(part as object).eq("id", id).select("id"));
    if (!error && data?.length) return true;
    notify(error ? plainError(error.message, "Couldn't save the template") : "Template deleted by a team member");
    return false;
  });
}

function Missing({ error, loaded, back }: { error: string; loaded: boolean; back: { label: string; onClick: () => void } }) {
  return (
    <Page icon={<ScrollText size={14} />} title={loaded ? "Template not found" : ""} back={back}>
      {error ? <ErrorNote message={error} /> : loaded ? <Empty figure="query" title="Template not found" action={<Button onClick={back.onClick}>All templates</Button>} /> : <Loading shape="record" />}
    </Page>
  );
}
const useBackTo = (kind: Kind) => {
  const router = useRouter();
  return { label: kind === "proposals" ? "Proposal templates" : "Contract templates", onClick: () => router.push(`/${kind}/templates`) };
};
const Status = ({ children }: { children: React.ReactNode }) => (
  <span role="status" className="text-[12px] text-faint">
    {children}
  </span>
);

type Proposal = { id: string; name: string; slides: Slide[]; stage: Stage; about: string; guide: string; is_default: boolean };

export function ProposalTemplate({ id }: { id: string }) {
  const rec = useTemplate<Proposal>("proposals", id, "id, name, slides, stage, about, guide, is_default");
  const back = useBackTo("proposals");
  if (!rec.data?.row) return <Missing error={rec.error} loaded={Boolean(rec.data)} back={back} />;
  return <ProposalForm row={rec.data.row} own={rec.data.own} back={back} />;
}

function ProposalForm({ row, own, back }: { row: Proposal; own: Own; back: { label: string; onClick: () => void } }) {
  const { ws } = useApp();
  const router = useRouter();
  const admin = ws.role !== "member";
  const [name, setName] = useState(row.name);
  const [info, setInfo] = useState({ stage: row.stage, about: row.about, guide: row.guide });
  const [slides, setSlides] = useState(row.slides);
  const [open, setOpen] = useState<string | null>(null);
  const save = useSaved<Omit<Proposal, "id" | "is_default">>("proposals", row.id);
  const note = (part: Partial<typeof info>) => { setInfo((i) => ({ ...i, ...part })); save.push(part); };
  const deck: Deck = { agency: ws.name, logo: own.logo, client: "Client name", title: "", date: fmtDay(todayIn(ws.timezone), { year: true }), lines: own.lines, taxBp: 0, currency: ws.currency };
  return (
    <Page icon={<Presentation size={14} />} title={name} back={back} flush badge={row.is_default ? <Badge tone="brand">Default</Badge> : undefined} onRename={admin ? (n) => { setName(n.slice(0, 200)); save.push({ name: n.slice(0, 200) }); } : undefined} actions={<><Status>{SAVE_WORDS[save.state]}</Status><Button onClick={() => void save.flush().then(() => router.push(`/proposals/new?template=${row.id}`))}><Plus size={14} /> New proposal</Button></>}>
      <TwoSides
        edit={admin ? (
          <div className="space-y-8">
            <Section icon={<Sliders />} label="Details">
              <div className="mt-1 space-y-0.5">
                <Property icon={<Shapes />} label="Stage">
                  <Select<Stage> className={quiet} ariaLabel="Stage" value={info.stage} onChange={(stage) => note({ stage })} options={STAGES.map((s) => ({ value: s, label: STAGE[s].label }))} />
                </Property>
                <Property icon={<AlignLeft />} label="Description">
                  <textarea aria-label="Description" placeholder="Purpose of the template" rows={1} maxLength={300} className={`${quiet} block resize-none field-sizing-content`} value={info.about} onChange={(e) => note({ about: e.target.value.replace(/\n/g, " ") })} />
                </Property>
                <Property icon={<Sparkles />} label="AI instructions">
                  <textarea aria-label="AI instructions" placeholder="Tone, focus and rules for this template" rows={1} maxLength={4000} className={`${quiet} block resize-none field-sizing-content`} value={info.guide} onChange={(e) => note({ guide: e.target.value })} />
                </Property>
              </div>
            </Section>
            <ProposalEditor slides={slides} lines={own.lines} open={open} setOpen={setOpen} onChange={(s) => { setSlides(s); save.push({ slides: s }); }} />
          </div>
        ) : null}
        view={<Branded look={own.look}><SlideStack slides={slides} d={deck} open={open} onOpen={admin ? setOpen : undefined} /></Branded>}
      />
    </Page>
  );
}

/** The editor beside what the client sees. On a phone, one at a time. */
export function TwoSides({ edit, view }: { edit: React.ReactNode; view: React.ReactNode }) {
  const [side, setSide] = useState<"edit" | "preview">("edit");
  if (!edit) return <div className="min-h-full bg-canvas px-4 py-6 md:p-8"><div className="mx-auto max-w-[760px]">{view}</div></div>;
  return (
    <>
      <div className="flex justify-center border-b border-line p-2 lg:hidden">
        <Segmented value={side} onChange={setSide} options={[{ value: "edit", label: "Editor", icon: <Pencil size={14} /> }, { value: "preview", label: "Preview", icon: <Eye size={14} /> }]} />
      </div>
      <div className="lg:grid lg:h-full lg:grid-cols-2">
        <div className={`min-h-0 overflow-y-auto px-4 py-6 md:px-8 md:py-8 ${side === "edit" ? "" : "hidden lg:block"}`}>
          <div className="mx-auto w-full max-w-[600px]">{edit}</div>
        </div>
        <div className={`min-h-0 overflow-y-auto border-line bg-canvas px-4 py-6 md:px-8 md:py-8 lg:border-l ${side === "preview" ? "" : "hidden lg:block"}`}>
          <div className="mx-auto w-full max-w-[760px]">
            <p className="label-mono mb-3 hidden items-center gap-1.5 lg:flex">
              <Eye size={14} /> Preview
            </p>
            {view}
          </div>
        </div>
      </div>
    </>
  );
}

export function ContractTemplate({ id }: { id: string }) {
  const rec = useTemplate<Contract>("contracts", id, CONTRACT);
  const back = useBackTo("contracts");
  if (!rec.data?.row) return <Missing error={rec.error} loaded={Boolean(rec.data)} back={back} />;
  return <ContractForm row={rec.data.row} own={rec.data.own} back={back} />;
}

function ContractForm({ row, own, back }: { row: Contract; own: Own; back: { label: string; onClick: () => void } }) {
  const { sb, ws } = useApp();
  const admin = ws.role !== "member";
  const [k, setK] = useState(row);
  const save = useSaved<Contract>("contracts", row.id);
  const patch = (part: Partial<Contract>) => {
    setK((now) => ({ ...now, ...part }));
    save.push(part);
  };
  const load = async () => (await sb.from("files").select("data").eq("id", k.file_id!).single()).data?.data as string | null;
  const values = { ...SAMPLE, agency: ws.name };
  const view = <Branded look={own.look}><ContractView c={{ name: k.name, file: k.file_id ?? undefined, pages: k.pages, fields: k.fields, signer: own.signer ?? undefined, values, filled: {} }} terms={fillWords(k.body, values)} me={NOBODY} load={load} agency={ws.name} logo={own.logo} /></Branded>;
  return (
    <Page icon={<ScrollText size={14} />} title={k.name} back={back} flush badge={k.is_default ? <Badge tone="brand">Default</Badge> : undefined} onRename={admin ? (n) => patch({ name: n.slice(0, 200) }) : undefined} actions={<Status>{SAVE_WORDS[save.state]}</Status>}>
      {!admin ? (
        <TwoSides edit={null} view={view} />
      ) : k.file_id ? (
        <FieldPlacer id={k.file_id} load={load} pages={k.pages} fields={k.fields} onChange={(fields) => patch({ fields })} />
      ) : (
        <TwoSides
          edit={<ContractWriter body={k.body} onChange={(body) => patch({ body })} />}
          view={view}
        />
      )}
    </Page>
  );
}
