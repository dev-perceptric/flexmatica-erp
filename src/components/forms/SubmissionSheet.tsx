"use client";

import { useRouter } from "next/navigation";
import { AlignLeft, Building, Download, FormIcon, Handshake, Mail, Paperclip, Phone, ShieldCheck, Target, Trash, UserIcon } from "../Icons";
import { Sheet } from "../Overlay";
import { Badge, Button, Empty, ErrorNote, Loading, must, Section, useApp, useLoad, when } from "../ui";
import { deleteLater, notify } from "../Undo";
import { sourceFacts, type Kept, type Source } from "@/lib/forms/schema";
import { fmtDay } from "@/lib/format";
import { attempt } from "../screens/quoteBits";
import { KIND, TYPE, type FormKind } from "./bits";

export type Submission = {
  id: string;
  form_id: string | null;
  form_name: string;
  kind: FormKind;
  answers: Kept[];
  name: string | null;
  email: string | null;
  phone: string | null;
  company_id: string | null;
  deal_id: string | null;
  source: Source;
  spam: string | null;
  created_at: string;
  companies: { id: string; name: string } | null;
};
export const SUBMISSION = "id, form_id, form_name, kind, answers, name, email, phone, company_id, deal_id, source, spam, created_at, companies(id, name)";

/** An answer as words. A file's answer is "id:name". */
export const answerWords = (k: Kept) => (k.type === "file" && Array.isArray(k.value) ? k.value.map((v) => v.slice(37)).join(", ") : k.type === "date" && typeof k.value === "string" ? fmtDay(k.value, { year: true }) : Array.isArray(k.value) ? k.value.join(", ") : k.value);

/** Everything one person sent: their answers, where they came from, and what it became. */
export function SubmissionSheet({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const { sb, ws } = useApp();
  const router = useRouter();
  const rec = useLoad(async () => ({ s: must(await sb.from("form_submissions").select(SUBMISSION).eq("workspace_id", ws.id).eq("id", id).limit(1)) as unknown as Submission[] }), `submission:${id}`);
  const s = rec.data?.s[0];
  async function download(file: string, name: string) {
    const got = await attempt(() => sb.from("form_files").select("data").eq("id", file).single(), "Couldn't download the file");
    if (!got) return;
    const bytes = Uint8Array.from(atob((got.data as { data: string }).data), (c) => c.charCodeAt(0));
    // Always saved, never opened here: it came from a stranger.
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  async function keep() {
    if (!(await attempt(() => sb.rpc("form_unspam", { p_id: id })))) return;
    notify("Moved to submissions");
    rec.reload();
    onChange();
  }
  function remove() {
    onClose();
    deleteLater("Deleted 1 submission", [id], async () => {
      const { error } = await sb.from("form_submissions").delete().eq("id", id).select("id");
      if (error) throw new Error(error.message);
    }, onChange);
  }
  const from = s ? sourceFacts(s.source) : [];
  return (
    <Sheet open onClose={onClose} over label="Submission" title={s ? s.name ?? s.companies?.name ?? s.email ?? "Submission" : "Submission"}>
      {!s ? (
        <div className="p-5">{rec.error ? <ErrorNote message={rec.error} /> : rec.data ? <Empty compact figure="query" title="Submission not found" /> : <Loading />}</div>
      ) : (
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
              <Badge tone={KIND[s.kind].tone}>{KIND[s.kind].label}</Badge>
              {s.spam ? <Badge tone="red">Spam</Badge> : null}
              <span className="inline-flex items-center gap-1.5 [&_svg]:text-faint"><FormIcon size={14} /> {s.form_name}</span>
              <span className="tabular-nums">{when(s.created_at)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {s.spam ? <Button onClick={() => void keep()}><ShieldCheck size={14} /> Not spam</Button> : null}
              {s.companies ? <Button variant={s.spam ? "ghost" : "primary"} onClick={() => router.push(`/clients/${s.company_id}`)}><Building size={14} /> Open client</Button> : null}
              {s.deal_id ? <Button variant="ghost" onClick={() => router.push("/deals")}><Handshake size={14} /> Deals</Button> : null}
              {s.email ? <Button variant="ghost" onClick={() => window.location.assign(`mailto:${s.email}`)}><Mail size={14} /> Email</Button> : null}
              <Button variant="ghost" onClick={remove}><Trash size={14} /> Delete</Button>
            </div>
          </div>
          <Section icon={<AlignLeft size={14} />} label="Answers">
            <dl className="mt-2 divide-y divide-line-light">
              {s.answers.map((k) => (
                <div key={k.id} className="py-2.5">
                  <dt className="flex items-start gap-1.5 text-[12px] text-muted [&_svg]:mt-0.5 [&_svg]:shrink-0 [&_svg]:text-faint">{TYPE[k.type]?.icon} <span className="min-w-0 wrap-anywhere">{k.label}</span></dt>
                  <dd className="mt-1 text-[13px] whitespace-pre-wrap wrap-anywhere">
                    {k.type === "file" && Array.isArray(k.value) ? (
                      <span className="flex flex-col items-start gap-1">
                        {k.value.map((v) => (
                          <button key={v} type="button" onClick={() => void download(v.slice(0, 36), v.slice(37))} className="inline-flex min-h-7 items-center gap-1.5 rounded-md text-left hover:underline">
                            <Paperclip size={14} className="text-faint" /> {v.slice(37)} <Download size={13} className="text-faint" />
                          </button>
                        ))}
                      </span>
                    ) : k.type === "url" ? (
                      <a className="hover:underline" target="_blank" rel="noreferrer nofollow" href={/^https?:\/\//i.test(String(k.value)) ? String(k.value) : `https://${String(k.value)}`}>{k.value}</a>
                    ) : k.type === "multi" && Array.isArray(k.value) ? (
                      <span className="flex flex-wrap gap-1.5">{k.value.map((v) => <Badge key={v}>{v}</Badge>)}</span>
                    ) : k.type === "rating" ? <span className="tabular-nums">{k.value} <span className="text-faint">stars</span></span> : (
                      answerWords(k)
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
          {s.kind === "client" && (s.name || s.phone) ? (
            <Section icon={<UserIcon size={14} />} label="Contact">
              <ul className="mt-2 space-y-1.5 [&_li]:flex [&_li]:items-center [&_li]:gap-2 [&_svg]:text-faint">
                {s.name ? <li><UserIcon size={14} /> {s.name}</li> : null}
                {s.phone ? <li><Phone size={14} /> {s.phone}</li> : null}
              </ul>
            </Section>
          ) : null}
          {s.kind === "lead" && from.length ? (
            <Section icon={<Target size={14} />} label="Source">
              <dl className="mt-2 space-y-1.5">
                {from.map(([k, v]) => <div key={k} className="grid grid-cols-[130px_1fr] gap-2"><dt className="text-muted">{k}</dt><dd className="min-w-0 wrap-anywhere">{v}</dd></div>)}
              </dl>
            </Section>
          ) : null}
        </div>
      )}
    </Sheet>
  );
}
