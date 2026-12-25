"use client";

import { useRef, useState } from "react";
import { askConfirm } from "../Dialogs";
import { Pencil, Plus, Trash } from "../Icons";
import { Modal } from "../Overlay";
import { Button, CardHead, ErrorNote, Field, IconButton, Input, Loading, must, Panel, Segmented, TextArea, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { formatMoney } from "@/lib/books/money";
import type { Every } from "@/lib/quotes";
import { MoneyInput } from "./Quote";
import { attempt } from "./quoteBits";

type Service = { id: string; name: string; description: string; price: number; every: Every };

/** What the agency sells, to drop into quotes. */
export function Services() {
  const { sb, ws } = useApp();
  const [open, setOpen] = useState<Service | "new" | null>(null);
  const list = useLoad(async () => must(await sb.from("services").select("id, name, description, price, every").eq("workspace_id", ws.id).order("created_at")) as Service[], `${ws.id}:services`);
  async function remove(s: Service) {
    if (!(await askConfirm(`Delete “${s.name}”?`, { body: "Quotes that have it keep it.", ok: "Delete", danger: true }))) return;
    if (await attempt(() => sb.from("services").delete().eq("id", s.id).select("id"), "Couldn't delete it")) list.reload();
  }
  return (
    <Panel>
      <CardHead label="Services" count={list.data?.length || undefined}>
        <IconButton label="Add a service" onClick={() => setOpen("new")}>
          <Plus size={14} />
        </IconButton>
      </CardHead>
      {list.error ? <ErrorNote message={list.error} /> : null}
      {list.data ? null : <Loading />}
      {list.data?.length === 0 ? <p className="p-4 text-muted">No services yet</p> : null}
      {list.data?.map((s) => (
        <div key={s.id} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-light px-4 py-2 last:border-0">
          <span className="min-w-0 flex-1 basis-40 wrap-anywhere">{s.name}</span>
          <span className="text-muted tabular-nums">{formatMoney(s.price, ws.currency)} {s.every === "month" ? "every month" : "once"}</span>
          <span className="flex">
            <IconButton label={`Edit ${s.name}`} onClick={() => setOpen(s)}>
              <Pencil size={14} />
            </IconButton>
            <IconButton label={`Delete ${s.name}`} align="end" onClick={() => void remove(s)}>
              <Trash size={14} />
            </IconButton>
          </span>
        </div>
      ))}
      {open ? <ServiceForm of={open === "new" ? null : open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); list.reload(); }} /> : null}
    </Panel>
  );
}

function ServiceForm({ of, onClose, onSaved }: { of: Service | null; onClose: () => void; onSaved: () => void }) {
  const { sb, ws } = useApp();
  const [s, setS] = useState(of ?? { name: "", description: "", price: 0, every: "month" as Every });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (part: Partial<Service>) => {
    setS({ ...s, ...part });
    setError("");
  };
  async function save() {
    if (busy) return;
    if (!s.name.trim()) return setError("Add a name");
    if (!s.price) return setError("Add a price");
    setBusy(true);
    const row = { name: s.name.trim(), description: s.description, price: s.price, every: s.every };
    const done = await attempt(() => (of ? sb.from("services").update(row).eq("id", of.id) : sb.from("services").insert({ ...row, workspace_id: ws.id })).select("id"));
    setBusy(false);
    if (done) onSaved();
  }
  return (
    <Modal
      title={of ? "Edit service" : "New service"}
      onClose={onClose}
      submit
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button busy={busy} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <Input aria-label="Name" autoFocus maxLength={200} placeholder="SEO retainer" value={s.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Billed">
          <Segmented<Every> value={s.every} onChange={(every) => set({ every })} options={[{ value: "month", label: "Every month" }, { value: "once", label: "Once" }]} />
        </Field>
        <Field label="Price">
          <MoneyInput label="Price" currency={ws.currency} value={s.price} onChange={(price) => set({ price })} />
        </Field>
        <Field label="What's included">
          <TextArea aria-label="What's included" rows={4} maxLength={4000} value={s.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}

/** What the client sees and signs besides the quote itself: the agency's logo and its own agreement. */
export function ClientPage() {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => must(await sb.from("workspaces").select("logo, agreement").eq("id", ws.id).single()) as { logo: string | null; agreement: string }, `${ws.id}:client-page`);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const save = async (part: { logo?: string | null; agreement?: string }) => {
    setBusy(true);
    const done = await attempt(() => sb.from("workspaces").update(part).eq("id", ws.id).select("id"));
    setBusy(false);
    if (done) rec.reload();
    return done;
  };
  async function logo(file: File | undefined) {
    if (!file) return;
    try {
      await save({ logo: await small(file) });
    } catch {
      notify("That picture didn't open. Try a PNG or JPG.");
    }
  }
  const agreement = text ?? rec.data?.agreement ?? "";
  return (
    <Panel>
      <CardHead label="Quotes" />
      {rec.error ? <ErrorNote message={rec.error} /> : null}
      {rec.data ? (
        <div className="space-y-4 p-4">
          <Field label="Logo" row>
            <div className="flex flex-wrap items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {rec.data.logo ? <img src={rec.data.logo} alt="Your logo" className="mr-2 h-9 max-w-40 object-contain" /> : null}
              <Button variant="ghost" busy={busy} onClick={() => pick.current?.click()}>
                {rec.data.logo ? "Change" : "Add a logo"}
              </Button>
              {rec.data.logo ? (
                <Button variant="plain" disabled={busy} onClick={() => void save({ logo: null })}>
                  Remove
                </Button>
              ) : null}
              <input ref={pick} type="file" accept="image/*" aria-label="Logo file" className="hidden" onChange={(e) => { void logo(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
          </Field>
          <Field label="Service agreement">
            <TextArea aria-label="Service agreement" rows={8} maxLength={20000} placeholder="Paste your agreement. Clients read and sign it with every quote." value={agreement} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Button busy={busy} disabled={text === null || text === rec.data.agreement} onClick={() => void save({ agreement }).then((ok) => ok && setText(null))}>
            Save
          </Button>
        </div>
      ) : (
        <Loading />
      )}
    </Panel>
  );
}

/** A picture made small enough to travel with every quote: a PNG at most 480 by 160. */
async function small(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // A drawing file can have no size of its own.
    const [w, h] = [img.naturalWidth || 480, img.naturalHeight || 160];
    for (const most of [1, 0.6, 0.35]) {
      const scale = Math.min((480 * most) / w, (160 * most) / h, 1);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const png = canvas.toDataURL("image/png");
      if (png.length <= 300_000) return png;
    }
    throw new Error("too big");
  } finally {
    URL.revokeObjectURL(url);
  }
}
