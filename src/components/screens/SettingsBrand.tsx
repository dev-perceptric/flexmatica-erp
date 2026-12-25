"use client";

import { useState } from "react";
import { Globe, Palette, Refresh } from "../Icons";
import { Button, ErrorNote, Loading, must, Notice, Property, quiet, Section, useApp, useLoad } from "../ui";
import { BrandFields, BrandPreview, kitOf, lookUp, type Kit } from "./BrandFields";
import { attempt } from "./quoteBits";

/** The look clients see. Every change is saved as it's made; a website's brand is saved once it's been read. */
export function BrandSection() {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => must(await sb.from("workspaces").select("brand, logo").eq("id", ws.id).single()) as { brand: unknown; logo: string | null }, `${ws.id}:brand`);
  const [mine, setMine] = useState<Kit | null>(null);
  const [site, setSite] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null);
  const kit = mine ?? (rec.data ? kitOf(rec.data) : null);
  async function save(next: Kit) {
    const was = kit;
    setMine(next);
    if (!(await attempt(() => sb.from("workspaces").update(next).eq("id", ws.id).select("id")))) setMine(was);
  }
  const address = site ?? kit?.brand.site ?? "";
  async function read(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !kit || !address.trim()) return;
    setBusy(true);
    setNote(null);
    try {
      const { note: said, ...found } = await lookUp(sb, ws.id, address);
      await save({ brand: { ...found.brand, style: kit.brand.style, wide: found.logo ? found.brand.wide : kit.brand.wide }, logo: found.logo ?? kit.logo });
      setSite(null);
      if (said && !(kit.logo && /No logo/.test(said))) setNote({ text: said });
    } catch (e) {
      setNote({ bad: true, text: e instanceof Error ? e.message : String(e) });
    }
    setBusy(false);
  }
  return (
    <Section icon={<Palette />} label="Brand">
      {rec.error ? <ErrorNote message={rec.error} /> : null}
      {kit ? (
        <div className="mt-1 space-y-0.5">
          <form onSubmit={read}>
            <Property icon={<Globe />} label="Website">
              <div className="flex flex-wrap items-center gap-1">
                <input aria-label="Website" inputMode="url" autoCapitalize="none" maxLength={300} placeholder="youragency.com" className={`${quiet} min-w-40 flex-1`} value={address} onChange={(e) => setSite(e.target.value)} />
                <Button type="submit" variant="plain" busy={busy} disabled={!address.trim()}>
                  {busy ? null : <Refresh size={14} />} {kit.brand.site && address.trim() === kit.brand.site ? "Refresh brand" : "Import brand"}
                </Button>
              </div>
            </Property>
          </form>
          {note ? <div className="py-1">{note.bad ? <ErrorNote message={note.text} /> : <Notice message={note.text} />}</div> : null}
          <BrandFields kit={kit} onChange={(k) => void save(k)} />
          <div className="mt-4 rounded-xl bg-canvas p-4 sm:p-8">
            <BrandPreview agency={ws.name} currency={ws.currency} kit={kit} />
          </div>
        </div>
      ) : (
        <Loading />
      )}
    </Section>
  );
}
