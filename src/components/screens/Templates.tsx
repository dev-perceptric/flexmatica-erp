"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { askConfirm } from "../Dialogs";
import { Copy, MoreHorizontal, PageText, Plus, Presentation, ScrollText, Signature, Star, Templates, Trash, Upload } from "../Icons";
import { Menu } from "../RecordBits";
import { Badge, Button, ErrorNote, Loading, must, Page, Section, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { copySlides, starter, type Slide } from "@/lib/proposal";
import type { Contract, Signer } from "@/lib/contracts/place";
import { uploadContract } from "@/lib/contracts/upload";
import { readBrand } from "@/lib/brand";
import { plainError } from "@/lib/retry";
import { AgencySigner } from "./AgencySigner";
import { attempt } from "./quoteBits";

type Proposal = { id: string; name: string; slides: Slide[]; is_default: boolean };
type Loaded = { proposals: Proposal[]; contracts: Contract[]; signer: Signer | null; about: string };
export const CONTRACT = "id, name, body, file_id, pages, fields, is_default";

/** Everything quotes are made from besides services: proposals, contracts and the agency's own signature. */
export function TemplatesScreen() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const admin = ws.role !== "member";
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const list = useLoad(
    async (): Promise<Loaded> => {
      const [p, c, w] = await Promise.all([
        sb.from("proposals").select("id, name, slides, is_default").eq("workspace_id", ws.id).order("created_at"),
        sb.from("contracts").select(CONTRACT).eq("workspace_id", ws.id).order("created_at"),
        sb.from("workspaces").select("signer, brand").eq("id", ws.id).single(),
      ]);
      const own = must(w) as { signer: Signer | null; brand: unknown };
      return { proposals: must(p) as Proposal[], contracts: must(c) as Contract[], signer: own.signer, about: readBrand(own.brand).about };
    },
    `${ws.id}:templates`,
    `scr:${ws.id}:templates`,
  );
  const d = list.data;
  async function make(kind: "proposals" | "contracts", row: object) {
    const first = !d?.[kind].length;
    const made = await attempt(() => sb.from(kind).insert({ workspace_id: ws.id, is_default: first, ...row }).select("id").single(), "Couldn't create it");
    if (made) router.push(`/templates/${kind}/${(made.data as { id: string }).id}`);
  }
  async function upload(f: File | undefined) {
    if (!f || busy) return;
    setBusy("upload");
    try {
      const { name, ...rest } = await uploadContract(sb, ws, f);
      await make("contracts", { name, ...rest });
    } catch (e) {
      notify(plainError(e instanceof Error ? e.message : "", "Upload failed"));
    }
    setBusy("");
  }
  const rows = (kind: "proposals" | "contracts", items: { id: string; name: string; is_default: boolean; icon: React.ReactNode; note: string; copy: object }[]) => (
    <ul aria-label={kind === "proposals" ? "Proposals" : "Contracts"} className="mt-1 divide-y divide-line-light">
      {items.map((t) => (
        <li key={t.id} className="flex min-h-11 items-center gap-2">
          <button type="button" onClick={() => router.push(`/templates/${kind}/${t.id}`)} className="-ml-2 flex min-h-9 min-w-0 flex-1 flex-wrap items-center gap-x-2 rounded-md px-2 py-1 text-left hover:bg-hover [&_svg]:size-4 [&_svg]:text-faint">
            {t.icon}
            <span className="min-w-0 wrap-anywhere">{t.name}</span>
            {t.is_default ? <Badge tone="brand">Default</Badge> : null}
            <span className="ml-auto text-muted tabular-nums">{t.note}</span>
          </button>
          {admin ? (
            <Menu
              label={`${t.name} actions`}
              icon={<MoreHorizontal size={16} />}
              items={[
                { label: t.is_default ? "Remove as default" : "Set as default", icon: <Star size={14} />, onClick: () => void attempt(() => sb.from(kind).update({ is_default: !t.is_default }).eq("id", t.id).select("id")).then((ok) => ok && list.reload()) },
                { label: "Duplicate", icon: <Copy size={14} />, onClick: () => void make(kind, { ...t.copy, name: `${t.name} copy`.slice(0, 200), is_default: false }) },
                { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove(kind, t) },
              ]}
            />
          ) : null}
        </li>
      ))}
      {items.length ? null : <li className="flex min-h-11 items-center text-muted">{kind === "proposals" ? "No proposals yet" : "No contracts yet"}</li>}
    </ul>
  );
  async function remove(kind: "proposals" | "contracts", t: { id: string; name: string }) {
    if (!(await askConfirm(`Delete “${t.name}”?`, { body: "Sent quotes are not affected.", ok: "Delete", danger: true }))) return;
    if (await attempt(() => sb.from(kind).delete().eq("id", t.id).select("id"), "Couldn't delete it")) list.reload();
  }
  return (
    <Page icon={<Templates size={14} />} title="Templates">
      <div className="mx-auto w-full max-w-[720px] space-y-10 py-2">
        {list.error ? <ErrorNote message={list.error} /> : null}
        {!d ? list.error ? null : <Loading /> : (
          <>
            <Section icon={<Presentation />} label="Proposals" count={d.proposals.length} actions={admin ? <Button variant="plain" onClick={() => void make("proposals", { name: "SEO proposal", slides: starter(d.about) })}><Plus size={14} /> New proposal</Button> : null}>
              {rows("proposals", d.proposals.map((p) => ({ ...p, icon: <Presentation />, note: `${p.slides.length} ${p.slides.length === 1 ? "slide" : "slides"}`, copy: { slides: copySlides(p.slides) } })))}
            </Section>
            <Section
              icon={<ScrollText />}
              label="Contracts"
              count={d.contracts.length}
              actions={
                admin ? (
                  <>
                    <input ref={file} type="file" accept="application/pdf,.pdf" aria-label="Contract PDF" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
                    <Button variant="plain" busy={busy === "upload"} onClick={() => file.current?.click()}><Upload size={14} /> Upload PDF</Button>
                    <Button variant="plain" onClick={() => void make("contracts", { name: "Service agreement" })}><Plus size={14} /> New contract</Button>
                  </>
                ) : null
              }
            >
              {rows("contracts", d.contracts.map((c) => ({ ...c, icon: c.file_id ? <PageText /> : <ScrollText />, note: c.file_id ? `PDF, ${c.pages.length} ${c.pages.length === 1 ? "page" : "pages"}` : "Text", copy: { body: c.body, file_id: c.file_id, pages: c.pages, fields: c.fields } })))}
            </Section>
            <Section icon={<Signature />} label="Agency signature">
              <AgencySigner signer={d.signer} onSaved={(signer) => list.set((x) => (x ? { ...x, signer } : x))} />
            </Section>
          </>
        )}
      </div>
    </Page>
  );
}
