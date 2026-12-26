"use client";

import { useState } from "react";
import { AlignLeft, ArrowLeft, ArrowRight, CalendarSync, Coins, Copy, Dollar, LayoutGrid, MoreHorizontal, Package, Percent, Plus, Repeat, Star, Tag, Trash } from "../Icons";
import { askConfirm } from "../Dialogs";
import { OnTop } from "../Floating";
import { Modal } from "../Overlay";
import { EVERY_ICON } from "../QuotePaper";
import { Menu } from "../RecordBits";
import { Button, Checkbox, Field, Input, Property, quiet, Section, Segmented, useApp } from "../ui";
import { formatMoney } from "@/lib/books/money";
import { addPack, addYearly, BOX, canPayYearly, copyOffers, EVERIES, firstPack, MAX_LINES, MAX_PACKS, packFacts, settle, toBp, toPacks, toSingle, type Every, type Line, type Pack } from "@/lib/quotes";
import { Cancel } from "./moneyBits";
import { QuoteLines, type Service } from "./QuoteLines";

/** The tab with what every package has. */
export const EVERY_PACKAGE = "all";
type Offers = { lines: Line[]; packages: Pack[] };

/** What a quote costs: one price, or up to four packages of which the client picks one. `tab` is the package that's open. */
export function Pricing({ id, value, currency, taxBp, services, tab: asked, setTab, onChange, onSavedService }: { id: string; value: Offers; currency: string; taxBp: number; services: Service[]; tab: string; setTab: (id: string) => void; onChange: (o: Offers) => void; onSavedService: () => void }) {
  const { sb, ws } = useApp();
  const [busy, setBusy] = useState(false);
  const { lines, packages } = value;
  const many = packages.length > 0;
  const pack = packages.find((k) => k.id === asked) ?? (asked === EVERY_PACKAGE ? undefined : packages.find((k) => k.id === firstPack(packages)));
  const at = pack ? packages.indexOf(pack) : -1;
  const set = (o: Offers) => onChange(settle(o.lines, o.packages));
  const edit = (part: Partial<Pack>) => pack && set({ lines, packages: packages.map((k) => (k.id === pack.id ? { ...k, ...part } : part.best ? { ...k, best: false } : k)) });
  // Monthly and one-time work are always there. A quarter or a year is there once it's asked for.
  const [opened, setOpened] = useState<Every[]>([]);
  const uses = (every: Every, within?: string | null) => every === "month" || every === "once" || opened.includes(every) || lines.some((l) => l.every === every && (within === undefined || !l.package || !within || l.package === within));
  const [yearly, setYearly] = useState(false);
  const canYearly = (from?: string) => {
    const own = lines.filter((l) => (from ? l.package === from : !l.optional));
    return own.some((l) => canPayYearly(l) && l.name.trim() && l.price) && lines.length + own.length <= MAX_LINES;
  };
  const lists = (within?: string | null) => (
    <>
    {EVERIES.filter((every) => uses(every, within)).map((every) => (
      <QuoteLines key={`${within}:${every}`} every={every} within={within} lines={lines} currency={currency} taxBp={taxBp} services={services} setLines={(l) => set({ lines: l, packages })} onSavedService={onSavedService} />
    ))}
    {EVERIES.some((e) => !uses(e, within)) ? (
      <div className="-ml-2 flex flex-wrap gap-x-1">
        {EVERIES.filter((e) => !uses(e, within)).map((e) => (
          <Button key={e} variant="plain" onClick={() => setOpened([...opened, e])}>
            {EVERY_ICON[e]} Add {BOX[e].title.toLowerCase()}
          </Button>
        ))}
      </div>
    ) : null}
    </>
  );

  async function many_() {
    if (many || busy) return;
    setBusy(true);
    // An agency's packages are mostly the same, so an empty quote starts with the ones it offered last.
    const last = lines.length ? null : ((await sb.from("quotes").select("lines, packages").eq("workspace_id", ws.id).neq("id", id).neq("packages", "[]").order("number", { ascending: false }).limit(1)).data?.[0] as Offers | undefined);
    setBusy(false);
    onChange(last ? copyOffers(last) : toPacks(lines));
    setTab("");
  }
  async function one() {
    if (!many) return;
    const keep = pack ?? packages.find((k) => k.id === firstPack(packages))!;
    if (lines.some((l) => l.package) && !(await askConfirm("Single price", { body: `The services of ${keep.name.trim() || "this package"} stay on the quote. The other packages are removed.`, ok: "Remove packages", danger: true }))) return;
    onChange(toSingle(lines, keep.id));
  }
  async function remove() {
    if (!pack) return;
    if (lines.some((l) => l.package === pack.id) && !(await askConfirm(`Remove ${pack.name.trim() || "this package"}?`, { ok: "Remove", danger: true }))) return;
    set({ lines: lines.filter((l) => l.package !== pack.id), packages: packages.filter((k) => k !== pack) });
    setTab("");
  }
  const move = (by: number) => {
    const next = [...packages];
    [next[at], next[at + by]] = [next[at + by]!, next[at]!];
    set({ lines, packages: next });
  };
  const add = (from?: string) => {
    const { id: made, ...next } = addPack(value, from);
    onChange(next);
    setTab(made);
  };
  const room = packages.length < MAX_PACKS;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={many ? "many" : "one"} onChange={(v) => void (v === "many" ? many_() : one())} options={[{ value: "one", label: "Single price", icon: <Dollar /> }, { value: "many", label: "Packages", icon: <LayoutGrid /> }]} />
        {!many && canYearly() ? (
          <Button variant="plain" onClick={() => setYearly(true)}>
            <CalendarSync size={14} /> Add yearly option
          </Button>
        ) : null}
      </div>
      {many ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented value={pack?.id ?? EVERY_PACKAGE} onChange={setTab} options={[...packages.map((k, i) => ({ value: k.id, label: k.name.trim() || `Package ${i + 1}`, icon: k.best ? <Star /> : <Package /> })), { value: EVERY_PACKAGE, label: "All packages", icon: <LayoutGrid /> }]} />
            {room ? (
              <Button variant="plain" onClick={() => add()}>
                <Plus size={14} /> Add package
              </Button>
            ) : null}
          </div>
          {pack ? (
            <Section
              key={pack.id}
              icon={<Package />}
              label="Package"
              actions={
                <Menu
                  label="Package actions"
                  icon={<MoreHorizontal size={15} />}
                  items={[
                    ...(room && lines.length + lines.filter((l) => l.package === pack.id).length <= MAX_LINES ? [{ label: "Duplicate", icon: <Copy size={14} />, onClick: () => add(pack.id) }] : []),
                    ...(room && canYearly(pack.id) ? [{ label: "Copy with yearly price", icon: <CalendarSync size={14} />, onClick: () => setYearly(true) }] : []),
                    ...(at > 0 ? [{ label: "Move left", icon: <ArrowLeft size={14} />, onClick: () => move(-1) }] : []),
                    ...(at < packages.length - 1 ? [{ label: "Move right", icon: <ArrowRight size={14} />, onClick: () => move(1) }] : []),
                    ...(packages.length > 2 ? [{ label: "Remove", icon: <Trash size={14} />, danger: true, onClick: () => void remove() }] : []),
                  ]}
                />
              }
            >
              <div className="mt-1 space-y-0.5">
                <Property icon={<Tag />} label="Name">
                  <input aria-label="Package name" placeholder="Package name" autoFocus={!pack.name} maxLength={60} className={quiet} value={pack.name} onChange={(e) => edit({ name: e.target.value })} />
                </Property>
                <Property icon={<AlignLeft />} label="Description">
                  <textarea aria-label="Package description" placeholder="Short description" rows={1} maxLength={400} className={`${quiet} block !py-1.5 resize-none field-sizing-content`} value={pack.text} onChange={(e) => edit({ text: e.target.value.replace(/\s*\n\s*/g, " ") })} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
                </Property>
                <Property icon={<Star />} label="Recommended">
                  <span className="px-2">
                    <Checkbox label="Recommended" checked={pack.best} onChange={(best) => edit({ best })} />
                  </span>
                </Property>
              </div>
            </Section>
          ) : null}
          {lists(pack?.id ?? null)}
        </>
      ) : (
        lists()
      )}
      {yearly ? <OnTop><YearlyDialog of={(bp) => addYearly(value, pack?.id, bp)} currency={currency} onClose={() => setYearly(false)} onAdd={({ id: made, ...next }) => { onChange(next); setTab(made); setYearly(false); }} /></OnTop> : null}
    </>
  );
}

/** The same package paid by the year: how much less, and what that comes to. */
function YearlyDialog({ of, currency, onAdd, onClose }: { of: (bp: number) => Offers & { id: string }; currency: string; onAdd: (o: Offers & { id: string }) => void; onClose: () => void }) {
  const [text, setText] = useState("10%");
  const bp = text.trim() ? toBp(text) : 0;
  const ok = bp !== null && bp >= 0 && bp <= 9000;
  const made = of(ok ? bp : 0);
  const { totals, saves } = packFacts(made.lines, made.id);
  const year = totals.find((t) => t.every === "year")?.total ?? 0;
  const money = (n: number) => formatMoney(n, currency);
  return (
    <Modal title="Yearly price" onClose={onClose} submit footer={<><Cancel onClose={onClose} /><Button disabled={!ok} onClick={() => ok && onAdd(made)}><Plus size={14} /> Add package</Button></>}>
      <Field icon={<Percent />} label="Discount" error={ok ? undefined : "Percentage up to 90 required"}>
        <Input autoFocus aria-label="Discount" inputMode="decimal" className="tabular-nums" aria-invalid={!ok || undefined} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="mt-3 space-y-0.5">
        <Property icon={<CalendarSync />} label="Yearly price"><span className="px-2 py-1.5 font-medium tabular-nums">{money(year)}</span></Property>
        <Property icon={<Repeat />} label="Per month"><span className="px-2 py-1.5 tabular-nums">{money(Math.round(year / 12))}</span></Property>
        <Property icon={<Coins />} label="Client saves"><span className="px-2 py-1.5 tabular-nums">{money(saves)} per year</span></Property>
      </div>
    </Modal>
  );
}

/** What the preview shows as picked: the package that's open in the editor. */
export const previewOf = (o: Offers, tab: string) => (o.packages.some((k) => k.id === tab) ? tab : firstPack(o.packages));
