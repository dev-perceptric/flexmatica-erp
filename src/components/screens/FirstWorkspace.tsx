"use client";

import { useState } from "react";
import { Card } from "../Card";
import { useDb } from "../Db";
import { ArrowRight, Building, Globe } from "../Icons";
import { Mark } from "../Mark";
import { Button, ErrorNote, Field, Input, Notice } from "../ui";
import { plainError } from "@/lib/plainError";
import { BrandFields, BrandPreview, lookUp, PLAIN_KIT, type Kit } from "./BrandFields";

/** A new agency: its name and website, then the brand found there, on a quote of its own. */
export function FirstWorkspace({ onMade }: { onMade: (id: string) => void }) {
  const sb = useDb();
  const [name, setName] = useState("");
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [made, setMade] = useState<{ id: string; kit: Kit; note: string } | null>(null);
  async function make(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    const { data, error: failed } = await sb.rpc("create_workspace", { p_name: name, p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    if (failed) {
      setBusy(false);
      return setError(plainError(failed.message, "Couldn't create it"));
    }
    const id = data as string;
    if (!site.trim()) return onMade(id);
    try {
      const { note, ...kit } = await lookUp(sb, id, site);
      setMade({ id, kit, note });
    } catch (e) {
      setMade({ id, kit: PLAIN_KIT, note: e instanceof Error ? e.message : String(e) });
    }
    setBusy(false);
  }
  async function keep() {
    if (busy || !made) return;
    setBusy(true);
    setError("");
    const { error: failed } = await sb.from("workspaces").update(made.kit).eq("id", made.id);
    if (!failed) return onMade(made.id);
    setBusy(false);
    setError(plainError(failed.message, "Couldn't save"));
  }
  if (made)
    return (
      <main className="min-h-dvh bg-shell p-3 sm:p-6">
        <div className="mx-auto grid w-full max-w-[1080px] items-start gap-3 lg:min-h-[calc(100dvh-48px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-6">
          <div className="space-y-5 rounded-lg bg-panel p-6 shadow-card">
            <div className="space-y-4">
              <Mark size={28} />
              <h1 className="text-[20px] font-semibold">Agency brand</h1>
            </div>
            {made.note ? <Notice message={made.note} /> : null}
            <BrandFields kit={made.kit} onChange={(kit) => setMade({ ...made, kit })} />
            {error ? <ErrorNote message={error} /> : null}
            <Button busy={busy} className="w-full" onClick={() => void keep()}>
              Continue <ArrowRight size={14} />
            </Button>
          </div>
          <div className="rise">
            <BrandPreview agency={name.trim()} currency="USD" kit={made.kit} />
          </div>
        </div>
      </main>
    );
  return (
    <Card title="Agency details">
      <form onSubmit={make} className="space-y-4">
        <Field icon={<Building />} label="Agency name">
          <Input aria-label="Agency name" autoFocus required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field icon={<Globe />} label="Website">
          <Input aria-label="Website" inputMode="url" autoCapitalize="none" placeholder="youragency.com" maxLength={300} value={site} onChange={(e) => setSite(e.target.value)} />
        </Field>
        {error ? <ErrorNote message={error} /> : null}
        <Button type="submit" busy={busy} className="w-full">
          {busy && site.trim() ? "Reading your website" : "Continue"}
        </Button>
      </form>
      <button type="button" className="text-muted hover:text-ink" onClick={() => void sb.auth.signOut()}>
        Sign out
      </button>
    </Card>
  );
}
