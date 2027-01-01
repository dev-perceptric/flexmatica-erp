"use client";

import { useState } from "react";
import { Pencil } from "../Icons";
import { Modal } from "../Overlay";
import { FieldGroup } from "../RecordBits";
import { Select } from "../Select";
import { Button, Checkbox, Dot, ErrorNote, Field, IconButton, Switch, useApp } from "../ui";
import { notify } from "../Undo";
import { isClosed, stateTones, type Mate } from "@/lib/projects";
import { aroundApproval, type FlowState, type Move } from "@/lib/rules";
import { saveError } from "./shared";
import { Faces, mateChoices, nameIn } from "./taskBits";
import { Several } from "./TaskSheet";

type How = "any" | "some" | "ask";
const howOf = (s: FlowState): How => (s.yes_to ? "ask" : s.moves.length ? "some" : "any");

/** Where tasks can go from each column, who may move them, and which columns wait for an approval. */
export function ProjectFlow({ states, team, people, onChanged }: { states: FlowState[]; team: Mate[]; people: Mate[]; onChanged: () => void }) {
  const [open, setOpen] = useState<FlowState | null>(null);
  const tones = stateTones(states);
  const nameOf = (id: string | null) => states.find((s) => s.id === id)?.name ?? "";
  const say = (s: FlowState) => [
    s.yes_to ? `Waits for ${s.approvers.length ? s.approvers.map((a) => nameIn(team, a)).join(" or ") : "the lead or an admin"}: yes to ${nameOf(s.yes_to)}, no to ${nameOf(s.no_to)}` : s.moves.length ? `To ${s.moves.map((m) => `${nameOf(m.to)}${m.by.length ? ` (${m.by.map((a) => nameIn(team, a)).join(", ")})` : ""}`).join(", ")}` : "To any column",
    s.no_new ? "New tasks can't start here" : "",
    // A move that's listed on purpose works, also past an approval.
    ...states.filter((a) => a.yes_to && a.id !== s.id && !s.yes_to && s.moves.some((m) => aroundApproval(states.map((x) => (x.id === s.id ? { ...x, moves: [] } : x)), s.id, states.find((x) => x.id === m.to) ?? s)?.id === a.id)).map((a) => `Goes around the approval in ${a.name}`),
  ].filter(Boolean);
  return (
    <FieldGroup id="project:flow" title="Allowed moves">
      <ul className="divide-y divide-line-light px-2">
        {states.map((s) => (
          <li key={s.id} className="flex min-h-10 items-center gap-2.5 py-1.5 text-[13px]">
            <Dot tone={tones[s.name]!} />
            <span className="min-w-0 flex-1 wrap-anywhere">{s.name}{say(s).map((x) => <span key={x} className="block text-[12px] text-muted">{x}</span>)}</span>
            <IconButton label={`Edit moves from ${s.name}`} align="end" className="size-7" onClick={() => setOpen(s)}><Pencil size={13} /></IconButton>
          </li>
        ))}
      </ul>
      {open ? <MovesForm s={open} states={states} team={team} people={people} onClose={() => setOpen(null)} onDone={() => { setOpen(null); onChanged(); }} /> : null}
    </FieldGroup>
  );
}

function MovesForm({ s, states, team, people, onClose, onDone }: { s: FlowState; states: FlowState[]; team: Mate[]; people: Mate[]; onClose: () => void; onDone: () => void }) {
  const { sb } = useApp();
  const others = states.filter((x) => x.id !== s.id);
  const [how, setHow] = useState<How>(howOf(s));
  const [moves, setMoves] = useState<Move[]>(s.moves);
  const [ask, setAsk] = useState({ yes_to: s.yes_to ?? others.find((x) => x.position > s.position)?.id ?? others[0]?.id ?? "", no_to: s.no_to ?? others.findLast((x) => x.position < s.position)?.id ?? others[0]?.id ?? "", approvers: s.approvers });
  const [starts, setStarts] = useState(!s.no_new);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const by = (to: string) => moves.find((m) => m.to === to);
  async function save() {
    if (busy) return;
    if (how === "some" && !moves.length) return setError("Pick at least one column");
    setBusy(true);
    const { error: e } = await sb.rpc("state_rules_save", { p_state: s.id, d: { no_new: !starts, moves: how === "some" ? moves : [], ...(how === "ask" ? ask : {}) } });
    setBusy(false);
    if (e) return setError(saveError(e.message));
    notify("Moves saved");
    onDone();
  }
  const options = others.map((x) => ({ value: x.id, label: x.name }));
  return (
    <Modal title={`Moves from ${s.name}`} submit onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => void save()}>Save moves</Button></>}>
      <div className="space-y-4">
        <Field label="Tasks leave this column"><Select ariaLabel="Tasks leave this column" value={how} onChange={setHow} options={[{ value: "any" as How, label: "To any column" }, { value: "some" as How, label: "Only to some columns" }, { value: "ask" as How, label: "After an approval" }]} /></Field>
        {how === "some" ? (
          <ul className="space-y-1">
            {others.map((x) => (
              <li key={x.id} className="border-b border-line-light pb-1">
                <label className="flex min-h-8 items-center gap-2 text-[13px]"><Checkbox label={x.name} checked={!!by(x.id)} onChange={(on) => setMoves(on ? [...moves, { to: x.id, by: [] }] : moves.filter((m) => m.to !== x.id))} />{x.name}</label>
                {by(x.id) ? <Several name="people" label="Moved by" empty="Everyone" placeholder="Find a teammate" picked={by(x.id)!.by} choices={mateChoices(people)} show={<Faces who={by(x.id)!.by} team={team} names />} onSave={async (v) => { setMoves((all) => all.map((m) => (m.to === x.id ? { ...m, by: v } : m))); return true; }} /> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {how === "ask" ? (
          <div className="space-y-3">
            <Several name="people" label="Approvers" empty="Project lead and admins" placeholder="Find a teammate" picked={ask.approvers} choices={mateChoices(people)} show={<Faces who={ask.approvers} team={team} names />} onSave={async (approvers) => { setAsk((now) => ({ ...now, approvers })); return true; }} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Approved tasks go to"><Select ariaLabel="Approved tasks go to" value={ask.yes_to} onChange={(yes_to) => setAsk({ ...ask, yes_to })} options={options} /></Field>
              <Field label="Declined tasks go to"><Select ariaLabel="Declined tasks go to" value={ask.no_to} onChange={(no_to) => setAsk({ ...ask, no_to })} options={options} /></Field>
            </div>
          </div>
        ) : null}
        {how === "any" ? null : <p className="text-[12px] text-muted">{how === "ask" ? "One yes or no is enough. The project lead and admins can always answer. Nobody else can move a task past this column, and neither can an automation." : "The project lead and admins can make these moves too."}</p>}
        {isClosed(s.kind) ? null : (
          <div className="flex items-start gap-3">
            <Switch label="New tasks can start here" on={starts} onChange={setStarts} />
            <span className="min-w-0 text-[13px] font-medium">New tasks can start here</span>
          </div>
        )}
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
