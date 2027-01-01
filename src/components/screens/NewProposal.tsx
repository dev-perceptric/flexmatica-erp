"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Building, Check, Folder, Plus, Presentation, Sparkles, Templates } from "../Icons";
import { RecordPicker, type RecordName } from "../Records";
import { Select, selectField } from "../Select";
import { Badge, Button, ErrorNote, Field, Loading, Page, Section, useApp, useLoad } from "../ui";
import { copySlides, newSlide } from "@/lib/proposal";
import { STAGE } from "@/lib/starters";
import { useFolders } from "./folderBits";
import { KitLook, useKits, type Kit } from "./proposalTemplates";
import { attempt, makeQuote } from "./quoteBits";
import { NewRecord } from "./shared";

/** Who a proposal is for, where it's kept and which template it starts from. `?quote=` puts it on a quote that's already there. */
export function NewProposal({ ai }: { ai: boolean }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const asked = useSearchParams();
  const quote = asked.get("quote");
  const kits = useKits();
  const folders = useFolders();
  const [client, setClient] = useState<RecordName | null>(null);
  const [folder, setFolder] = useState(asked.get("folder") ?? "");
  const [picked, setPicked] = useState<string | null>(asked.get("template"));
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<"" | "ai" | "plain">("");
  const [error, setError] = useState("");
  const from = useLoad(async () => {
    const known = asked.get("client");
    if (quote) return ((await sb.from("quotes").select("companies(id, name)").eq("id", quote).maybeSingle()).data as unknown as { companies: RecordName } | null)?.companies ?? null;
    return known ? ((await sb.from("companies").select("id, name").eq("id", known).maybeSingle()).data as RecordName | null) : null;
  }, `new-proposal:${quote ?? asked.get("client") ?? ""}`);
  const who = client ?? from.data ?? null;
  const kit = kits.all.find((k) => k.key === picked) ?? kits.own.find((k) => k.is_default) ?? kits.all.find((k) => k.stage === "proposal") ?? null;

  async function make(how: "ai" | "plain", start: Pick<Kit, "slides"> | null = kit) {
    if (busy) return;
    if (!who) return setError("Client required");
    if (!start) return;
    setBusy(how);
    const proposal = copySlides(start.slides);
    const id = quote
      ? (await attempt(() => sb.from("quotes").update({ proposal }).eq("id", quote).eq("status", "draft").select("id").single(), "Couldn't create the proposal")) && quote
      : await makeQuote(sb, ws, who.id, undefined, { proposal, folder_id: folder || null });
    if (!id) return setBusy("");
    router.push(how === "ai" ? `/proposals/build/${id}?template=${kit!.key}` : `/quotes/${id}?part=proposal`);
  }
  const back = quote ? { label: "Quote", onClick: () => router.push(`/quotes/${quote}?part=proposal`) } : { label: "Proposals", onClick: () => router.push("/proposals") };
  const card = (k: Kit) => {
    const on = k.key === kit?.key;
    return (
      <li key={k.key}>
        <button type="button" role="radio" aria-checked={on} onClick={() => setPicked(k.key)} className={`relative block h-full w-full rounded-xl p-2 text-left transition-[background-color,box-shadow] duration-[var(--duration-fast)] hover:bg-hover ${on ? "shadow-[0_0_0_2px_var(--color-brand)]" : ""}`}>
          <KitLook kit={k} brand={kits.brand} />
          <span className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="min-w-0 font-medium wrap-anywhere">{k.name}</span>
            <Badge tone={STAGE[k.stage].tone}>{STAGE[k.stage].label}</Badge>
          </span>
          {k.about ? <span className="mt-0.5 block text-muted wrap-anywhere">{k.about}</span> : null}
          {on ? <span className="pop-once absolute top-0 right-0 grid size-5 translate-x-1/3 -translate-y-1/3 place-items-center rounded-full bg-brand text-white"><Check size={12} /></span> : null}
        </button>
      </li>
    );
  };
  return (
    <Page
      icon={<Presentation size={14} />}
      title="New proposal"
      back={back}
      flush
      actions={
        <>
          <Button variant={ai ? "ghost" : "primary"} busy={busy === "plain"} disabled={!kit} onClick={() => void make("plain")}>
            {ai ? "Create without AI" : <><Plus size={14} /> Create proposal</>}
          </Button>
          {ai ? (
            <Button busy={busy === "ai"} disabled={!kit} onClick={() => void make("ai")}>
              <Sparkles size={14} /> Create with AI
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-8 px-(--gutter) py-6">
        {error ? <ErrorNote message={error} /> : null}
        <div className="grid max-w-[960px] gap-x-8 gap-y-4 sm:grid-cols-2">
          <Field icon={<Building />} label="Client" aside={quote ? undefined : <button type="button" className="flex items-center gap-1 text-[12px] text-muted hover:text-ink" onClick={() => setAdding(true)}><Plus size={12} /> New client</button>}>
            {quote ? <p className="flex min-h-8 items-center font-medium wrap-anywhere">{who?.name}</p> : <RecordPicker sb={sb} wsId={ws.id} type="company" value={who} onChange={(c) => { setClient(c); setError(""); if (!c) from.set(() => null); }} placeholder="Client name" />}
          </Field>
          {quote ? null : (
            <Field icon={<Folder />} label="Folder" aside={<button type="button" className="flex items-center gap-1 text-[12px] text-muted hover:text-ink" onClick={() => void folders.add().then((id) => id && setFolder(id))}><Plus size={12} /> New folder</button>}>
              <Select className={selectField} ariaLabel="Folder" value={folders.list.some((f) => f.id === folder) ? folder : ""} onChange={setFolder} options={[{ value: "", label: "No folder" }, ...folders.list.map((f) => ({ value: f.id, label: f.name }))]} />
            </Field>
          )}
        </div>
        <Section icon={<Templates />} label="Template" actions={<Button variant="plain" onClick={() => void make("plain", { slides: [newSlide("cover")] })}><Plus size={14} /> Blank proposal</Button>}>
          {kits.brand ? <ul role="radiogroup" aria-label="Template" className="-mx-2 mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{kits.all.map(card)}</ul> : kits.rec.error ? <ErrorNote message={kits.rec.error} /> : <Loading />}
        </Section>
      </div>
      {adding ? (
        <NewRecord
          type="company"
          picks
          onClose={() => setAdding(false)}
          onMade={async (id) => {
            const { data } = await sb.from("companies").select("id, name").eq("id", id).single();
            setClient(data as RecordName);
            setError("");
            setAdding(false);
          }}
        />
      ) : null}
    </Page>
  );
}
