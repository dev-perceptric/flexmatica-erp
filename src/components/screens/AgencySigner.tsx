"use client";

import { useRef, useState } from "react";
import { Pencil, Signature, Tag, User } from "../Icons";
import { Modal } from "../Overlay";
import { SignatureBox, type SignatureHandle } from "../SignatureBox";
import { Button, ErrorNote, Field, Input, Loading, must, Section, useApp, useLoad } from "../ui";
import type { Signer } from "@/lib/contracts/place";
import { readProfile, titleOf } from "@/lib/setup";
import { attempt } from "./quoteBits";

/** Who signs contracts for the agency, and how. It goes on every contract that has a place for it. */
export function AgencySigner({ signer, onSaved }: { signer: Signer | null; onSaved: (s: Signer) => void }) {
  const { ws } = useApp();
  const [open, setOpen] = useState(false);
  const admin = ws.role !== "member";
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2">
      {signer ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {signer.mark ? <img src={signer.mark} alt={`Signature of ${signer.name}`} className="h-10 max-w-40 rounded-md bg-white object-contain px-2" /> : null}
          <span className="min-w-0 flex-1 basis-32 wrap-anywhere">
            {signer.name}
            {signer.title ? <span className="block text-muted">{signer.title}</span> : null}
          </span>
        </>
      ) : (
        <span className="min-w-0 flex-1 text-muted">No agency signature yet</span>
      )}
      {admin ? (
        <Button variant="ghost" onClick={() => setOpen(true)}>
          {signer ? <Pencil size={14} /> : <Signature size={14} />} {signer ? "Edit signature" : "Add signature"}
        </Button>
      ) : null}
      {open ? <SignerForm signer={signer} onClose={() => setOpen(false)} onSaved={(s) => { setOpen(false); onSaved(s); }} /> : null}
    </div>
  );
}

/** The same, as a part of Settings. */
export function SignatureSection() {
  const { sb, ws } = useApp();
  const rec = useLoad(async () => must(await sb.from("workspaces").select("signer").eq("id", ws.id).single()) as { signer: Signer | null }, `${ws.id}:signer`);
  return (
    <Section icon={<Signature />} label="Agency signature">
      {rec.error ? <ErrorNote message={rec.error} /> : rec.data ? <AgencySigner signer={rec.data.signer} onSaved={(signer) => rec.set(() => ({ signer }))} /> : <Loading />}
    </Section>
  );
}

function SignerForm({ signer, onClose, onSaved }: { signer: Signer | null; onClose: () => void; onSaved: (s: Signer) => void }) {
  const { sb, ws } = useApp();
  const [name, setName] = useState(signer?.name ?? "");
  const [title, setTitle] = useState(signer?.title ?? (ws.role === "owner" ? titleOf(readProfile(ws.profile)) : ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<SignatureHandle>(null);
  async function save() {
    if (busy) return;
    if (name.trim().length < 2) return setError("Full name required");
    setBusy(true);
    const made = await box.current?.make();
    if (!made) {
      setBusy(false);
      return setError("Signature required");
    }
    const next: Signer = { name: name.trim(), title: title.trim(), mark: made.mark };
    const done = await attempt(() => sb.from("workspaces").update({ signer: next }).eq("id", ws.id).select("id"));
    setBusy(false);
    if (done) onSaved(next);
  }
  return (
    <Modal
      title="Agency signature"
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
        <Field icon={<User />} label="Full name">
          <Input aria-label="Full name" autoFocus maxLength={200} value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
        </Field>
        <Field icon={<Tag />} label="Job title">
          <Input aria-label="Job title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <SignatureBox ref={box} name={name} onChange={() => {}} />
        {error ? <ErrorNote message={error} /> : null}
      </div>
    </Modal>
  );
}
