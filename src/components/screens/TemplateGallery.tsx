"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Branded } from "../Branded";
import { Copy, MoreHorizontal, Plus, Presentation, Sparkles, Star, Trash } from "../Icons";
import { Modal } from "../Overlay";
import { SlideStack } from "../ProposalEditor";
import { Menu } from "../RecordBits";
import { Badge, Button, Empty, ErrorNote, Loading, useApp } from "../ui";
import { deleteLater, useHidden } from "../Undo";
import { copySlides, newSlide } from "@/lib/proposal";
import { STAGE, STAGES } from "@/lib/starters";
import { KitLook, useDeck, type Kit, type Kits } from "./proposalTemplates";
import { attempt } from "./quoteBits";

/** What can be done with a template, for the gallery and its preview. */
export function useKitActions(kits: Kits) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const make = async (k: Pick<Kit, "name" | "about" | "guide" | "stage" | "slides">) => {
    const made = await attempt(() => sb.from("proposals").insert({ workspace_id: ws.id, name: k.name.slice(0, 200), about: k.about, guide: k.guide, stage: k.stage, slides: copySlides(k.slides), is_default: false }).select("id").single(), "Couldn't create the template");
    if (made) router.push(`/proposals/${(made.data as { id: string }).id}`);
  };
  return {
    use: (k: Kit) => router.push(`/proposals/new?template=${k.key}`),
    edit: (k: Kit) => router.push(`/proposals/${k.key}`),
    make,
    blank: () => make({ name: "New template", about: "", guide: "", stage: "proposal", slides: [newSlide("cover"), newSlide("text"), newSlide("services"), newSlide("pricing")] }),
    preset: async (k: Kit) => {
      if (await attempt(() => sb.from("proposals").update({ is_default: !k.is_default }).eq("id", k.key).select("id").single(), "Couldn't save the template")) kits.rec.reload();
    },
    remove: (k: Kit) =>
      deleteLater(`Deleted ${k.name}`, [k.key], async () => {
        const { error } = await sb.from("proposals").delete().eq("id", k.key).select("id");
        if (error) throw new Error(error.message);
      }, kits.rec.reload),
  };
}

/** The templates by looks, in a column for each stage. */
export function TemplateGallery({ kits, find }: { kits: Kits; find: string }) {
  const { ws } = useApp();
  const admin = ws.role !== "member";
  const hidden = useHidden();
  const act = useKitActions(kits);
  const [look, setLook] = useState<Kit | null>(null);
  if (!kits.brand) return kits.rec.error ? <div className="p-4"><ErrorNote message={kits.rec.error} /></div> : <Loading shape="table" />;
  const want = find.trim().toLowerCase();
  const shown = kits.all.filter((k) => !hidden.has(k.key) && (!want || `${k.name} ${k.about}`.toLowerCase().includes(want)));
  if (!shown.length) return <Empty figure="query" title="No templates found" />;
  return (
    <div className="grid gap-x-6 gap-y-8 px-(--gutter) py-4 md:py-6 lg:grid-cols-3">
      {STAGES.map((stage) => {
        const mine = shown.filter((k) => k.stage === stage);
        return (
          <section key={stage} aria-label={STAGE[stage].label} className={`min-w-0 ${mine.length ? "" : "hidden lg:block"}`}>
            <h2 className="mb-3 flex items-center gap-2">
              <Badge tone={STAGE[stage].tone}>{STAGE[stage].label}</Badge>
              <span className="text-faint tabular-nums">{mine.length}</span>
            </h2>
            <ul className="-mx-2 grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
              {mine.map((k) => (
                <li key={k.key} className="group relative">
                  <button type="button" onClick={() => (k.own ? act.edit(k) : setLook(k))} className="block w-full rounded-xl p-2 text-left transition-colors duration-[var(--duration-fast)] hover:bg-hover">
                    <KitLook kit={k} brand={kits.brand} />
                    <span className="mt-2.5 flex items-center gap-1.5 pr-8">
                      <Presentation size={14} className="text-faint" />
                      <span className="min-w-0 font-medium wrap-anywhere">{k.name}</span>
                      {k.is_default ? <Badge tone="brand">Default</Badge> : k.own ? null : <Badge>Starter</Badge>}
                    </span>
                    {k.about ? <span className="mt-0.5 block text-muted wrap-anywhere">{k.about}</span> : null}
                  </button>
                  <div className="absolute right-2 bottom-2">
                    <Menu
                      label={`Actions for ${k.name}`}
                      icon={<MoreHorizontal size={15} />}
                      items={[
                        { label: "New proposal", icon: <Plus size={14} />, onClick: () => act.use(k) },
                        ...(admin ? [{ label: k.own ? "Duplicate" : "Add to templates", icon: <Copy size={14} />, onClick: () => void act.make(k.own ? { ...k, name: `${k.name} copy` } : k) }] : []),
                        ...(admin && k.own
                          ? [
                              { label: k.is_default ? "Remove default" : "Set as default", icon: <Star size={14} />, onClick: () => void act.preset(k) },
                              { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => act.remove(k) },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {look ? <Preview kit={look} kits={kits} onClose={() => setLook(null)} /> : null}
    </div>
  );
}

function Preview({ kit, kits, onClose }: { kit: Kit; kits: Kits; onClose: () => void }) {
  const { ws } = useApp();
  const act = useKitActions(kits);
  const d = useDeck(kits.brand, kit.name);
  return (
    <Modal
      wide
      title={kit.name}
      onClose={onClose}
      footer={
        <>
          {ws.role === "member" ? null : (
            <Button variant="ghost" onClick={() => void act.make(kit)}>
              <Copy size={14} /> Add to templates
            </Button>
          )}
          <Button onClick={() => act.use(kit)}>
            <Sparkles size={14} /> New proposal
          </Button>
        </>
      }
    >
      <div tabIndex={0} role="region" aria-label="Preview" className="max-h-[62vh] overflow-y-auto rounded-lg bg-canvas p-3">
        <Branded look={kits.brand?.look ?? null}><SlideStack slides={kit.slides} d={d} onOpen={() => {}} /></Branded>
      </div>
    </Modal>
  );
}
