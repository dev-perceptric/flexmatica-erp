"use client";

import { useState } from "react";
import { Ban, Branch, Check, ChevronRight, FileIcon, Flask, Plus, RouteIcon, Trash } from "../Icons";
import { Select, selectField } from "../Select";
import { Button, Empty, Field as Row, IconButton, Input, Section } from "../ui";
import { condWords, hasOptions, isText, newId, newStep, walk, type Answers, type Field, type Form, type Jump } from "@/lib/forms/schema";
import { CondEditor, startCond, type Change } from "./Build";

const [BOX, GAP, LANE] = [58, 34, 14];

/** The pages with every way through them, the rules behind it, and a test that lights the way answers lead. */
export function Logic({ form, change, open }: { form: Form; change: Change; open: (id: string) => void }) {
  const [test, setTest] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const all = form.steps.flatMap((s) => s.fields);
  const asks = all.filter((f) => !isText(f.type));
  const deciding = asks.filter((f) => all.some((x) => x.show?.field === f.id) || form.steps.some((s) => s.jumps.some((j) => j.when.field === f.id)));
  const { path, shown } = walk(form, answers);
  const lit = test ? path : null;
  const rules = form.steps.flatMap((s, i) => s.jumps.map((j) => ({ j, i })));
  const shows = all.filter((f) => f.show);
  const setJump = (id: string, next: Jump | null) => {
    // A rule lives on the page of the question it reads, so it's decided as soon as that page is done.
    const at = next ? form.steps.findIndex((s) => s.fields.some((f) => f.id === next.when.field)) : -1;
    const was = form.steps.findIndex((s) => s.jumps.some((j) => j.id === id));
    change({ ...form, steps: form.steps.map((s, i) => {
      if (at === was && i === at) return { ...s, jumps: s.jumps.map((j) => (j.id === id ? next! : j)) };
      const rest = s.jumps.filter((j) => j.id !== id);
      return i === at ? { ...s, jumps: [...rest, next!] } : { ...s, jumps: rest };
    }) }, `jump:${id}`);
  };
  const addRule = () => {
    const from = form.steps.slice(0, -1).flatMap((s) => s.fields).filter((f) => !isText(f.type));
    const q = from.findLast((f) => hasOptions(f.type)) ?? from.at(-1);
    if (!q) return;
    const i = form.steps.findIndex((s) => s.fields.includes(q));
    change({ ...form, steps: form.steps.map((s, k) => (k === i ? { ...s, jumps: [...s.jumps, { id: newId(), when: startCond(q), to: form.steps[i + 2]?.id ?? "end" }] } : s)) });
  };
  const canRule = form.steps.slice(0, -1).some((s) => s.fields.some((f) => !isText(f.type)));
  return (
    <div className="flex min-h-full flex-col lg:h-full lg:min-h-0 lg:flex-row">
      <div className="bg-canvas px-(--gutter) py-6 lg:w-[42%] lg:overflow-y-auto lg:border-r lg:border-line">
        <Map form={form} lit={lit} shown={test ? shown : null} />
      </div>
      <div className="min-w-0 flex-1 space-y-8 px-(--gutter) py-4 md:py-6 lg:overflow-y-auto">
        <Section icon={<RouteIcon size={14} />} label="Page rules" count={rules.length || undefined} actions={canRule ? <Button variant="ghost" onClick={addRule}><Plus size={14} /> Add rule</Button> : undefined}>
          {rules.length ? (
            <ul className="mt-3 divide-y divide-line-light">
              {rules.map(({ j, i }) => (
                <li key={j.id} className="grid gap-3 py-4 first:pt-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] sm:items-start">
                  <div className="space-y-1.5"><p className="label-mono">If</p><CondEditor from={form.steps.slice(0, -1).flatMap((s) => s.fields).filter((f) => !isText(f.type))} c={j.when} onChange={(when) => { const k = form.steps.findIndex((s) => s.fields.some((f) => f.id === when.field)); setJump(j.id, { ...j, when, to: j.to !== "end" && form.steps.findIndex((s) => s.id === j.to) <= k ? "end" : j.to }); }} /></div>
                  <ChevronRight size={16} className="mt-8 hidden text-faint sm:block" />
                  <div className="space-y-1.5"><p className="label-mono">Then go to</p><Select className={selectField} ariaLabel="Destination" value={j.to} onChange={(to) => setJump(j.id, { ...j, to })} options={[...form.steps.slice(i + 1).map((s, k) => ({ value: s.id, label: `Page ${i + k + 2}${s.title ? `: ${s.title}` : ""}` })), { value: "end", label: "Submission" }]} /></div>
                  <span className="sm:mt-6"><IconButton label="Delete rule" align="end" onClick={() => setJump(j.id, null)}><Trash size={14} /></IconButton></span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty compact figure="format" title={form.steps.length > 1 ? "No page rules" : "One page"} action={form.steps.length > 1 ? undefined : <Button variant="ghost" onClick={() => change({ ...form, steps: [...form.steps, newStep()] })}><Plus size={14} /> Add page</Button>}>
              {form.steps.length > 1 ? "Rules skip pages or end the form early." : "Rules connect two or more pages."}
            </Empty>
          )}
        </Section>
        <Section icon={<Branch size={14} />} label="Conditional questions" count={shows.length || undefined}>
          {shows.length ? (
            <ul className="mt-1.5">
              {shows.map((f) => (
                <li key={f.id}>
                  <button type="button" onClick={() => open(f.id)} className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-[13px] hover:bg-hover">
                    <Branch size={14} className="mt-0.5 text-signal" />
                    <span className="min-w-0 flex-1 wrap-anywhere"><span className="font-medium">{f.label || "Untitled question"}</span> <span className="text-muted">if {condWords(form, f.show!)}</span></span>
                    <ChevronRight size={14} className="mt-0.5 text-faint" />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-[13px] text-muted">None. Conditions are set on each question.</p>}
        </Section>
        {deciding.length ? (
          <Section icon={<Flask size={14} />} label="Logic test" actions={<Button variant="ghost" onClick={() => { setTest(!test); setAnswers({}); }}>{test ? <><Ban size={14} /> Stop test</> : <><Flask size={14} /> Start test</>}</Button>}>
            {test ? (
              <div className="rise mt-3 space-y-4">
                {deciding.filter((f) => shown.has(f.id)).map((f) => <Row key={f.id} label={f.label || "Untitled question"}><Try f={f} value={answers[f.id]} onChange={(v) => setAnswers({ ...answers, [f.id]: v })} /></Row>)}
                <p className="flex flex-wrap items-center gap-1.5 text-[13px]"><Check size={14} className="text-success" /> {path.map((i) => `Page ${i + 1}`).join(", ")}, submission</p>
              </div>
            ) : null}
          </Section>
        ) : null}
      </div>
    </div>
  );
}

function Try({ f, value, onChange }: { f: Field; value: unknown; onChange: (v: unknown) => void }) {
  if (hasOptions(f.type)) {
    const picked = f.type === "multi" ? ((value as string[] | undefined)?.[0] ?? "") : String(value ?? "");
    return <Select className={selectField} ariaLabel={f.label} value={picked} onChange={(v) => onChange(f.type === "multi" ? (v ? [v] : []) : v)} options={[{ value: "", label: "No answer" }, ...f.options.map((o) => ({ value: o.id, label: o.label })), ...(f.other ? [{ value: "other:x", label: "Other" }] : [])]} />;
  }
  if (["checkbox", "date", "file"].includes(f.type)) return <Select className={selectField} ariaLabel={f.label} value={value ? "yes" : ""} onChange={(v) => onChange(v ? (f.type === "checkbox" ? true : "2026-01-01") : undefined)} options={[{ value: "", label: "No answer" }, { value: "yes", label: "Answered" }]} />;
  return <Input aria-label={f.label} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
}

/** Pages top to bottom. The usual way runs down the middle; each rule is an arc on the right to where it leads. */
function Map({ form, lit, shown }: { form: Form; lit: number[] | null; shown: Set<string> | null }) {
  const n = form.steps.length;
  const top = (i: number) => i * (BOX + GAP);
  const mid = (i: number) => top(i) + BOX / 2;
  const height = top(n) + BOX;
  const jumps = form.steps.flatMap((s, i) => s.jumps.map((j) => ({ id: j.id, from: i, to: j.to === "end" ? n : form.steps.findIndex((t) => t.id === j.to) }))).filter((j) => j.to > j.from);
  const steps = lit ? [...lit, n] : [];
  const goes = (a: number, b: number) => steps.some((x, k) => x === a && steps[k + 1] === b);
  const lane = Math.min(5, jumps.length) * LANE + 16;
  return (
    <div className="flex max-w-[420px]" role="img" aria-label={`Page map: ${n} ${n === 1 ? "page" : "pages"}, ${jumps.length} ${jumps.length === 1 ? "rule" : "rules"}`}>
      <div className="relative min-w-0 flex-1" style={{ height }}>
        {[...form.steps, null].map((s, i) => {
          const off = lit && !steps.includes(i);
          const count = s ? s.fields.filter((f) => !isText(f.type) && (!shown || shown.has(f.id))).length : 0;
          return (
            <div key={s?.id ?? "end"} className="contents">
              <div className={`map-node absolute inset-x-0 flex items-center gap-3 rounded-lg bg-panel px-4 ${off ? "opacity-45" : ""} ${lit && !off ? "shadow-[0_0_0_2px_var(--green-9)]" : "shadow-chip"}`} style={{ top: top(i), height: BOX }}>
                {s ? <FileIcon size={16} className="shrink-0 text-faint" /> : <Check size={16} className="shrink-0 text-success" />}
                <span className="min-w-0 flex-1"><span className="line-clamp-1 text-[13px] font-medium" title={s?.title}>{s ? s.title || `Page ${i + 1}` : "Submission"}</span>{s ? <span className="block text-[12px] text-muted">{count} {count === 1 ? "question" : "questions"}</span> : null}</span>
              </div>
              {s ? <svg aria-hidden className="absolute left-1/2 -translate-x-1/2 overflow-visible" width="12" height={GAP} style={{ top: top(i) + BOX }}><path className="map-line" data-lit={goes(i, i + 1) || undefined} d={`M6 2 V${GAP - 4} M2 ${GAP - 9} L6 ${GAP - 4} L10 ${GAP - 9}`} /></svg> : null}
            </div>
          );
        })}
      </div>
      {jumps.length ? (
        <svg aria-hidden width={lane} height={height} className="shrink-0 overflow-visible">
          {jumps.map((j, k) => {
            const x = 10 + ((k % 5) + 1) * LANE;
            const [a, b] = [mid(j.from) + 8, mid(j.to) - 8];
            return <path key={j.id} className="map-line" data-rule data-lit={goes(j.from, j.to) || undefined} d={`M2 ${a} H${x - 8} Q${x} ${a} ${x} ${a + 8} V${b - 8} Q${x} ${b} ${x - 8} ${b} H4 M9 ${b - 4} L4 ${b} L9 ${b + 4}`} />;
          })}
        </svg>
      ) : null}
    </div>
  );
}
