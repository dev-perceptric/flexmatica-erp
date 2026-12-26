"use client";

import { useMemo } from "react";
import { Branded } from "../Branded";
import { SlideView, type Deck } from "../Slides";
import { Thumb } from "../Thumb";
import { must, useApp, useLoad } from "../ui";
import { readBrand, type Look } from "@/lib/brand";
import { fmtDay } from "@/lib/format";
import { hasContent, type Slide } from "@/lib/proposal";
import { newLine, todayIn, type Line } from "@/lib/quotes";
import { readProfile } from "@/lib/setup";
import { starters, type Stage } from "@/lib/starters";

/** A template to start from: the agency's own, or one of the starters. */
export type Kit = { key: string; own: boolean; name: string; about: string; guide: string; stage: Stage; is_default: boolean; slides: Slide[] };
type Own = { id: string; name: string; about: string; guide: string; stage: Stage; is_default: boolean; created_at: string; slides: Slide[] };
type Brand = { logo: string | null; look: Look | null; about: string; lines: Line[] };

/** Every template, the agency's own first, with what it takes to draw them in its brand. */
export function useKits() {
  const { sb, ws } = useApp();
  const { focus } = readProfile(ws.profile);
  const rec = useLoad(
    async (): Promise<{ own: Own[]; brand: Brand }> => {
      const [p, w, s] = await Promise.all([
        sb.from("proposals").select("id, name, about, guide, stage, is_default, created_at, slides").eq("workspace_id", ws.id).order("created_at"),
        sb.from("workspaces").select("logo, brand").eq("id", ws.id).single(),
        sb.from("services").select("name, description, price, every, rate").eq("workspace_id", ws.id).order("created_at").limit(6),
      ]);
      const w1 = must(w) as { logo: string | null; brand: object | null };
      return { own: must(p) as Own[], brand: { logo: w1.logo, look: Object.keys(w1.brand ?? {}).length ? readBrand(w1.brand) : null, about: readBrand(w1.brand).about, lines: (must(s) as Line[]).map((l) => newLine(l.every, l)) } };
    },
    `${ws.id}:proposal-kits`,
    `scr:${ws.id}:proposal-kits`,
  );
  const about = rec.data?.brand.about;
  const start = useMemo<Kit[]>(() => (about === undefined ? [] : starters(about, focus).map((s) => ({ ...s, own: false, is_default: false, slides: s.slides() }))), [about, focus]);
  const own: Kit[] = rec.data?.own.map(({ id, ...t }) => ({ ...t, key: id, own: true })) ?? [];
  return { rec, own, starters: start, all: [...own, ...start], brand: rec.data?.brand ?? null };
}
export type Kits = ReturnType<typeof useKits>;

export function useDeck(brand: Brand | null, title = ""): Deck {
  const { ws } = useApp();
  return { agency: ws.name, logo: brand?.logo ?? null, client: "Client name", title, date: fmtDay(todayIn(ws.timezone), { year: true }), lines: brand?.lines ?? [], packages: [], taxBp: 0, currency: ws.currency };
}

/** A template by its looks: the first slide, and the next three with something on them. */
export function KitLook({ kit, brand }: { kit: Kit; brand: Brand | null }) {
  const d = useDeck(brand, kit.name);
  const [first, ...rest] = kit.slides;
  if (!first) return null;
  const more = rest.filter((s) => hasContent(s, d.lines)).slice(0, 3);
  return (
    <Branded look={brand?.look ?? null}>
      <div className="space-y-1.5">
        <Thumb><SlideView s={first.heading ? first : { ...first, heading: kit.name }} d={d} n={1} of={kit.slides.length} /></Thumb>
        <div className="grid grid-cols-3 gap-1.5">
          {[0, 1, 2].map((i) => (more[i] ? <Thumb key={i}><SlideView s={more[i]} d={d} n={i + 2} of={kit.slides.length} /></Thumb> : <div key={i} className="aspect-video rounded-lg bg-subtle" />))}
        </div>
      </div>
    </Branded>
  );
}
