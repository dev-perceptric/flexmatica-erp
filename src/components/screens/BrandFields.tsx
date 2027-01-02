"use client";

import { useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Branded } from "../Branded";
import { ButtonShape, Palette, Picture, Presentation, Swatches, Trash, TypeIcon, Upload } from "../Icons";
import { QuotePaper, type Paper } from "../QuotePaper";
import { Select } from "../Select";
import { SlideView } from "../Slides";
import { Thumb } from "../Thumb";
import { Button, IconButton, Property, quiet, Segmented } from "../ui";
import { notify } from "../Undo";
import { FONTS, isHex, keepBrand, NO_BRAND, readBrand, STYLES, type Brand } from "@/lib/brand";
import { toHex } from "@/lib/cssColor";
import { fmtDay } from "@/lib/format";
import { smallLogo } from "@/lib/logo";
import { newSlide } from "@/lib/proposal";

export type Kit = { brand: Brand; logo: string | null };

/** Reads a website's brand on our server and makes its logo ready to keep. What the website doesn't say stays as in `now`. Throws a sentence for the person. */
export async function lookUp(sb: SupabaseClient, ws: string, site: string, now: Kit): Promise<Kit & { note: string; services: string[] }> {
  const { data } = await sb.auth.getSession();
  const res = await fetch("/api/brand", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: JSON.stringify({ ws, site }) }).catch(() => null);
  const got = (await res?.json().catch(() => null)) as { brand?: unknown; logo?: string | null; missing?: string[]; unsaid?: string[]; services?: string[]; error?: string } | null;
  if (!res?.ok || !got?.brand) throw new Error(got?.error ?? "Connection problem. Please try again.");
  const unsaid = got.unsaid ?? [];
  const brand = keepBrand(now.brand, readBrand(got.brand), unsaid);
  const logo = got.logo ? await smallLogo(got.logo, brand.colors.primary).catch(() => null) : null;
  const gone = got.missing ?? [];
  const note = [logo || now.logo ? "" : "No logo was found. Please upload one.", unsaid.includes("primary") ? "No colors were found on the website." : "", gone.length ? `${gone.join(" and ")} ${gone.length > 1 ? "are" : "is"} not available, so ${brand.fonts.body} is used instead.` : ""].filter(Boolean).join(" ");
  return { brand: { ...brand, wide: logo ? logo.wide : now.brand.wide }, logo: logo?.png ?? now.logo, note, services: got.services ?? [] };
}

const CORNERS = [
  { value: "0", label: "Square" },
  { value: "8", label: "Soft" },
  { value: "24", label: "Round" },
] as const;

/** Logo, colors, fonts and button corners, one line each. */
export function BrandFields({ kit, onChange }: { kit: Kit; onChange: (kit: Kit) => void }) {
  const { brand, logo } = kit;
  const pick = useRef<HTMLInputElement>(null);
  const set = (part: Partial<Brand>) => onChange({ ...kit, brand: { ...brand, ...part } });
  async function upload(file: File | undefined) {
    if (!file) return;
    try {
      const made = await smallLogo(file, brand.colors.primary);
      onChange({ brand: { ...brand, wide: made.wide }, logo: made.png });
    } catch {
      notify("Unsupported image. Please use a PNG or JPG file.");
    }
  }
  const fonts = (now: string) => [...new Set([now, brand.fonts.heading, brand.fonts.body, ...FONTS])].map((f) => ({ value: f, label: f }));
  return (
    <div className="space-y-0.5">
      <Property icon={<Picture />} label="Logo">
        <div className="flex flex-wrap items-center gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt="Agency logo" className="mx-2 h-8 max-w-40 object-contain" /> : null}
          <Button variant="plain" onClick={() => pick.current?.click()}>
            <Upload size={14} /> {logo ? "Replace" : "Upload"}
          </Button>
          {logo ? (
            <IconButton label="Remove logo" onClick={() => onChange({ brand: { ...brand, wide: false }, logo: null })}>
              <Trash size={14} />
            </IconButton>
          ) : null}
          <input ref={pick} type="file" accept="image/*" aria-label="Logo file" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      </Property>
      <Property icon={<Palette />} label="Main color">
        <Color label="Main color" value={brand.colors.primary} palette={brand.palette} onChange={(primary) => set({ colors: { ...brand.colors, primary } })} />
      </Property>
      <Property icon={<Swatches />} label="Accent">
        <Color label="Accent" value={brand.colors.accent} palette={brand.palette} onChange={(accent) => set({ colors: { ...brand.colors, accent } })} />
      </Property>
      <Property icon={<TypeIcon />} label="Heading font">
        <Select className={quiet} ariaLabel="Heading font" value={brand.fonts.heading} onChange={(heading) => set({ fonts: { ...brand.fonts, heading } })} options={fonts(brand.fonts.heading)} />
      </Property>
      <Property icon={<TypeIcon />} label="Body font">
        <Select className={quiet} ariaLabel="Body font" value={brand.fonts.body} onChange={(body) => set({ fonts: { ...brand.fonts, body } })} options={fonts(brand.fonts.body)} />
      </Property>
      <Property icon={<Presentation />} label="Style">
        <div className="flex"><Segmented value={brand.style} onChange={(style) => set({ style })} options={[...STYLES]} /></div>
      </Property>
      <Property icon={<ButtonShape />} label="Buttons">
        <div className="flex"><Segmented value={brand.radius < 4 ? "0" : brand.radius < 17 ? "8" : "24"} onChange={(v: "0" | "8" | "24") => set({ radius: Number(v) })} options={[...CORNERS]} /></div>
      </Property>
    </div>
  );
}

const PLAIN = ["#1b1b1b", "#2563eb", "#7c3aed", "#db2777", "#dc2626", "#ea580c", "#16a34a", "#0d9488"];

/** The website's own colors to pick from, and a line to type any other. */
function Color({ label, value, palette, onChange }: { label: string; value: string; palette: string[]; onChange: (hex: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const bad = typed !== null && !toHex(typed) && !toHex(`#${typed}`);
  const done = () => {
    const hex = typed === null ? null : (toHex(typed) ?? toHex(`#${typed}`));
    if (isHex(hex) && hex !== value) onChange(hex);
    if (typed === null || hex) setTyped(null);
  };
  const choices = [...new Set([value, ...(palette.length ? palette : PLAIN)])].slice(0, 8);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-2 py-1">
      <div role="radiogroup" aria-label={`${label} choices`} className="flex flex-wrap gap-1.5">
        {choices.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={c === value} aria-label={c} title={c} onClick={() => { setTyped(null); onChange(c); }} className={`size-5 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)] transition-transform duration-[var(--duration-fast)] ease-[var(--ease-out)] active:scale-90 ${c === value ? "outline-2 outline-offset-2 outline-ink" : ""}`} style={{ background: c }} />
        ))}
      </div>
      <input aria-label={label} aria-invalid={bad || undefined} spellCheck={false} maxLength={30} className={`${quiet} !w-24 tabular-nums max-sm:order-first max-sm:!-ml-2 max-sm:!w-full`} value={typed ?? value} onFocus={(e) => e.target.select()} onChange={(e) => setTyped(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); done(); } }} />
    </div>
  );
}

const line = (id: string, name: string, description: string, price: number, every: "month" | "once", optional = false) => ({ id, name, description, qty: 1, price, every, optional, picked: false });
const SAMPLE: Omit<Paper, "agency" | "logo" | "currency" | "expires_on"> = {
  client: "Northwind Dental",
  number: 1001,
  title: "Marketing retainer",
  intro: "",
  lines: [line("a", "Marketing retainer", "Campaigns, content and monthly reporting.", 180000, "month"), line("b", "Setup", "", 50000, "once")],
  packages: [],
  tax_bp: 0,
  starts: "sign",
  min_months: 3,
};

const COVER = newSlide("cover");
/** A proposal's cover and a quote in the brand, to see them where the client will. */
export function BrandPreview({ agency, currency, kit }: { agency: string; currency: string; kit: Kit }) {
  const [day] = useState(() => new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  return (
    <Branded look={kit.brand}>
      <div className="mb-4">
        <Thumb><SlideView s={COVER} d={{ ...SAMPLE, agency, logo: kit.logo, date: fmtDay(day, { year: true }), taxBp: 0, currency }} n={1} of={1} /></Thumb>
      </div>
      <QuotePaper q={{ ...SAMPLE, agency, logo: kit.logo, currency, expires_on: day }}>
        <span aria-hidden="true" className="block">
          <Button tabIndex={-1} className="pointer-events-none w-full">Sign quote</Button>
        </span>
      </QuotePaper>
    </Branded>
  );
}

export const kitOf = (row: { brand: unknown; logo: string | null }): Kit => ({ brand: readBrand(row.brand), logo: row.logo });
export const PLAIN_KIT: Kit = { brand: NO_BRAND, logo: null };
