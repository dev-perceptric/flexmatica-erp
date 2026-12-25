"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Branded } from "../Branded";
import { ContractView, NOBODY } from "../ContractView";
import { FieldPlacer } from "../FieldPlacer";
import { Braces, Eye, Pencil, Presentation, ScrollText } from "../Icons";
import { ProposalEditor, SlideStack } from "../ProposalEditor";
import type { Deck } from "../Slides";
import { areaClass, Badge, Button, Empty, ErrorNote, Loading, Page, Segmented, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { SAVE_WORDS, useAutosave } from "@/lib/autosave";
import { readBrand, type Look } from "@/lib/brand";
import type { Contract, Signer } from "@/lib/contracts/place";
import { fillWords, token, unknownWord, WORDS, type Values } from "@/lib/contracts/words";
import { fmtDay } from "@/lib/format";
import type { Slide } from "@/lib/proposal";
import { newLine, todayIn, type Line } from "@/lib/quotes";
import { plainError, withRetry } from "@/lib/retry";
import { CONTRACT } from "./Templates";

// The editors behind Templates: a proposal's slides, a written contract, or the fields on a contract PDF.

type Own = { logo: string | null; look: Look | null; signer: Signer | null; lines: Line[] };

function useTemplate<T>(kind: "proposals" | "contracts", id: string, columns: string) {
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
function useSaved<T extends object>(kind: "proposals" | "contracts", id: string) {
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
const useBackTo = () => {
  const router = useRouter();
  return { label: "Templates", onClick: () => router.push("/templates") };
};
const Status = ({ children }: { children: React.ReactNode }) => (
  <span role="status" className="text-[12px] text-faint">
    {children}
  </span>
);

export function ProposalTemplate({ id }: { id: string }) {
  const rec = useTemplate<{ id: string; name: string; slides: Slide[]; is_default: boolean }>("proposals", id, "id, name, slides, is_default");
  const back = useBackTo();
  if (!rec.data?.row) return <Missing error={rec.error} loaded={Boolean(rec.data)} back={back} />;
  return <ProposalForm row={rec.data.row} own={rec.data.own} back={back} />;
}

function ProposalForm({ row, own, back }: { row: { id: string; name: string; slides: Slide[]; is_default: boolean }; own: Own; back: { label: string; onClick: () => void } }) {
  const { ws } = useApp();
  const admin = ws.role !== "member";
  const [name, setName] = useState(row.name);
  const [slides, setSlides] = useState(row.slides);
  const [open, setOpen] = useState<string | null>(null);
  const save = useSaved<{ name: string; slides: Slide[] }>("proposals", row.id);
  const deck: Deck = { agency: ws.name, logo: own.logo, client: "Client name", title: "", date: fmtDay(todayIn(ws.timezone), { year: true }), lines: own.lines };
  return (
    <Page icon={<Presentation size={14} />} title={name} back={back} flush badge={row.is_default ? <Badge tone="brand">Default</Badge> : undefined} onRename={admin ? (n) => { setName(n.slice(0, 200)); save.push({ name: n.slice(0, 200) }); } : undefined} actions={<Status>{SAVE_WORDS[save.state]}</Status>}>
      <TwoSides
        edit={admin ? <ProposalEditor slides={slides} lines={own.lines} open={open} setOpen={setOpen} onChange={(s) => { setSlides(s); save.push({ slides: s }); }} /> : null}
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
  const back = useBackTo();
  if (!rec.data?.row) return <Missing error={rec.error} loaded={Boolean(rec.data)} back={back} />;
  return <ContractForm row={rec.data.row} own={rec.data.own} back={back} />;
}

/** In a template there's no quote yet, so each field shows its name. */
const SAMPLE = Object.fromEntries(WORDS.map((w) => [w.key, `[${w.label}]`])) as Values;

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
  const area = useRef<HTMLTextAreaElement>(null);
  function insert(word: string) {
    const el = area.current!;
    const [a, b] = [el.selectionStart, el.selectionEnd];
    // At once, so the next key goes into the text and never presses this button again.
    flushSync(() => patch({ body: (k.body.slice(0, a) + word + k.body.slice(b)).slice(0, 50000) }));
    el.focus();
    el.setSelectionRange(a + word.length, a + word.length);
  }
  const odd = k.file_id ? null : unknownWord(k.body);
  const view = <Branded look={own.look}><ContractView c={{ name: k.name, file: k.file_id ?? undefined, pages: k.pages, fields: k.fields, signer: own.signer ?? undefined, values, filled: {} }} terms={fillWords(k.body, values)} me={NOBODY} load={load} agency={ws.name} logo={own.logo} /></Branded>;
  return (
    <Page icon={<ScrollText size={14} />} title={k.name} back={back} flush badge={k.is_default ? <Badge tone="brand">Default</Badge> : undefined} onRename={admin ? (n) => patch({ name: n.slice(0, 200) }) : undefined} actions={<Status>{SAVE_WORDS[save.state]}</Status>}>
      {!admin ? (
        <TwoSides edit={null} view={view} />
      ) : k.file_id ? (
        <FieldPlacer id={k.file_id} load={load} pages={k.pages} fields={k.fields} onChange={(fields) => patch({ fields })} />
      ) : (
        <TwoSides
          edit={
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Quote fields">
                <Braces size={16} className="mr-1 text-faint" />
                {WORDS.map((w) => (
                  <button key={w.key} type="button" onClick={() => insert(token(w.key))} className="min-h-7 rounded-md px-2 text-[12px] text-body shadow-input hover:bg-hover">
                    {w.label}
                  </button>
                ))}
              </div>
              {odd !== null ? <ErrorNote message={`Unknown field: ${odd || "empty"}`} /> : null}
              <textarea ref={area} aria-label="Contract text" placeholder="Contract text" maxLength={50000} className={`${areaClass} block min-h-[50dvh] resize-none leading-relaxed field-sizing-content`} value={k.body} onChange={(e) => patch({ body: e.target.value })} />
            </div>
          }
          view={view}
        />
      )}
    </Page>
  );
}
