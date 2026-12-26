"use client";

import { useId, useState } from "react";
import { Select, selectField } from "../Select";
import { Input } from "../ui";
import { exampleOf, KINDS, newRate } from "@/lib/rates";
import { fromBp, rateProblem, toBp, type Rate } from "@/lib/quotes";
import { MoneyInput } from "./QuoteLines";

type Value = { price: number; rate: Rate };

/** A percentage: "10%" while it's read, plain digits while it's typed. Kept in hundredths of a percent. */
function ShareInput({ value, onChange }: { value: number; onChange: (bp: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <Input
      aria-label="Percentage"
      inputMode="decimal"
      placeholder="10%"
      className="tabular-nums"
      aria-invalid={(text !== null && toBp(text) === null) || undefined}
      value={text ?? (value ? `${fromBp(value)}%` : "")}
      onFocus={() => setText(value ? fromBp(value) : "")}
      onBlur={() => setText(null)}
      onChange={(e) => {
        setText(e.target.value);
        const to = toBp(e.target.value);
        if (to !== null) onChange(to);
      }}
    />
  );
}

/** A variable monthly price: how it's worked out, the least it costs and the most. */
export function RateFields({ price, rate: r, currency, onChange }: Value & { currency: string; onChange: (v: Value) => void }) {
  const id = useId();
  const set = (part: object) => onChange({ price, rate: { ...r, ...part } as Rate });
  const cell = (label: string, body: React.ReactNode, wide = "") => (
    <div className={`min-w-0 space-y-1 ${wide}`}>
      <p className="text-[12px] text-muted">{label}</p>
      {body}
    </div>
  );
  const third = "@min-[400px]:col-span-2";
  const limit = r.kind === "range" ? third : "@min-[400px]:col-span-3";
  const example = exampleOf({ price, rate: r }, currency);
  const low = r.most > 0 && price > 0 && r.most <= price;
  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 @min-[400px]:grid-cols-6">
        {cell("Price type", <Select className={selectField} ariaLabel="Price type" value={r.kind} onChange={(kind) => onChange({ price, rate: newRate(kind, r) })} options={(Object.keys(KINDS) as Rate["kind"][]).map((value) => ({ value, label: KINDS[value] }))} />, "col-span-2")}
        {r.kind === "unit" ? cell("Unit price", <MoneyInput label="Unit price" value={r.each} currency={currency} onChange={(each) => set({ each })} />, third) : null}
        {r.kind === "unit" ? cell("Unit", <Input aria-label="Unit" maxLength={40} placeholder="article" value={r.unit} onChange={(e) => set({ unit: e.target.value })} />, third) : null}
        {r.kind === "share" ? cell("Percentage", <ShareInput value={r.bp} onChange={(bp) => set({ bp })} />, third) : null}
        {r.kind === "share" ? cell("Of", <Input aria-label="Percentage of" maxLength={60} placeholder="ad spend" value={r.of} onChange={(e) => set({ of: e.target.value })} />, third) : null}
        {cell("Monthly minimum", <MoneyInput label="Monthly minimum" value={price} currency={currency} onChange={(n) => onChange({ price: n, rate: r })} />, limit)}
        {cell("Monthly maximum", <span aria-describedby={low ? id : undefined}><MoneyInput label="Monthly maximum" value={r.most} currency={currency} onChange={(most) => set({ most })} /></span>, limit)}
      </div>
      {low ? (
        <p id={id} role="alert" className="mt-2 text-[12px] text-danger">
          Maximum above the minimum required
        </p>
      ) : example && !rateProblem({ name: "", price, rate: r }) ? (
        <p className="mt-2 text-[12px] wrap-anywhere text-muted tabular-nums">Example: {example}</p>
      ) : null}
    </div>
  );
}
