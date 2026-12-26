"use client";

import { useEffect, useState } from "react";
import { useBooksReady } from "../Db";
import { askConfirm } from "../Dialogs";
import { Building, Calculator, Calendar, Check, CircleDashed, LinkIcon, Refresh, Trash } from "../Icons";
import { Select } from "../Select";
import { Badge, Button, ErrorNote, Loading, Property, quiet, Section, useApp, useLoad } from "../ui";
import { NAMES, type Provider } from "@/lib/composio";
import { fmtDate } from "@/lib/format";
import { SyncSection, type Ask } from "./SettingsSync";
import { useAccounting } from "./useAccounting";

type Row = { provider: Provider; status: "choose" | "connected" | "lapsed"; company_id: string | null; company_name: string | null; choices: { id: string; name: string }[]; connected_at: string };
const STATUS = { choose: ["amber", "Organization required"], connected: ["green", "Connected"], lapsed: ["amber", "Sign-in expired"] } as const;

/** The agency's own QuickBooks or Xero. Only the owner connects it, on that app's own pages. */
export function AccountingConnection() {
  const { sb, ws } = useApp();
  const ready = useBooksReady();
  const owner = ws.role === "owner";
  const [busy, setBusy] = useState(() => (owner && new URLSearchParams(window.location.search).has("accounting") ? "finish" : ""));
  const [error, setError] = useState("");
  const [picked, setPicked] = useState("");
  const rec = useLoad(async () => {
    const { data, error: failed } = await sb.from("accounting_connections").select("provider, status, company_id, company_name, choices, connected_at").eq("workspace_id", ws.id).maybeSingle();
    if (failed) throw new Error(failed.message);
    return { row: data as Row | null };
  }, `${ws.id}:accounting`);

  const ask = useAccounting();
  function ended(failed?: string) {
    setBusy("");
    setError(failed ?? "");
    rec.reload();
  }
  /** One step at a time, with its button busy. */
  async function run(step: string, more?: { provider?: Provider; company?: string }) {
    if (busy) return;
    setBusy(more?.provider ?? step);
    setError("");
    const { url, error: failed } = await ask(step, more);
    if (url) return window.location.assign(url);
    ended(failed);
  }
  useEffect(() => {
    if (!owner) return;
    const attempt = new URLSearchParams(window.location.search).get("accounting");
    // Back from the sign-in. The address is cleaned first: it works once.
    if (attempt) {
      window.history.replaceState(null, "", window.location.pathname);
      void ask("finish", { attempt }).then((r) => ended(r.error));
    } else void ask("check").then(({ changed }) => changed && rec.reload());
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const row = rec.data?.row;
  async function disconnect() {
    if (!row || !(await askConfirm(`Disconnect ${NAMES[row.provider]}?`, { ok: "Disconnect", danger: true }))) return;
    await run("disconnect");
  }
  const [tone, status] = row ? STATUS[row.status] : (["gray", "Not connected"] as const);
  return (
    <>
    <Section
      icon={<Calculator />}
      label="Accounting"
      actions={
        row && owner ? (
          <>
            {row.status === "lapsed" ? (
              <Button busy={busy === row.provider} disabled={!!busy} onClick={() => void run("connect", { provider: row.provider })}>
                <Refresh size={14} /> Reconnect
              </Button>
            ) : null}
            <Button variant="ghost" busy={busy === "disconnect"} disabled={!!busy} onClick={() => void disconnect()}>
              <Trash size={14} /> Disconnect
            </Button>
          </>
        ) : null
      }
    >
      {!rec.data ? (
        rec.error ? null : <Loading />
      ) : busy === "finish" ? (
        <Loading />
      ) : row ? (
        <div className="mt-1 space-y-0.5">
          <Property icon={<Calculator />} label="App">
            <span className="px-2 py-1.5">{NAMES[row.provider]}</span>
          </Property>
          <Property icon={<CircleDashed />} label="Status">
            <span className="px-2">
              <Badge tone={tone}>{status}</Badge>
            </span>
          </Property>
          {row.status === "choose" && owner ? (
            <Property icon={<Building />} label="Organization">
              <span className="flex flex-wrap items-center gap-2">
                <span className="min-w-40 flex-1">
                  <Select className={quiet} ariaLabel="Organization" value={picked} onChange={setPicked} options={row.choices.map((c) => ({ value: c.id, label: c.name }))} />
                </span>
                <Button busy={busy === "choose"} disabled={!picked || !!busy} onClick={() => void run("choose", { company: picked })}>
                  <Check size={14} /> Save
                </Button>
              </span>
            </Property>
          ) : row.company_name ? (
            <Property icon={<Building />} label={row.provider === "xero" ? "Organization" : "Company"}>
              <span className="px-2 py-1.5 wrap-anywhere">{row.company_name}</span>
            </Property>
          ) : null}
          <Property icon={<Calendar />} label="Connected">
            <span className="px-2 py-1.5">{fmtDate(row.connected_at)}</span>
          </Property>
        </div>
      ) : (
        <ul className="mt-1 divide-y divide-line-light">
          {ready.map((p) => (
            <li key={p} className="flex min-h-14 items-center gap-3 py-2">
              <span className="min-w-0 flex-1 font-medium">{NAMES[p]}</span>
              {owner ? (
                <Button variant="ghost" busy={busy === p} disabled={!!busy} onClick={() => void run("connect", { provider: p })}>
                  <LinkIcon size={14} /> Connect
                </Button>
              ) : (
                <Badge tone={tone}>{status}</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {rec.error || error ? (
        <div className="mt-2">
          <ErrorNote message={rec.error || error} />
        </div>
      ) : null}
    </Section>
    {row && row.status !== "choose" && busy !== "finish" ? <SyncSection key={`${row.provider}${row.company_id}${row.company_name}`} on={{ provider: row.provider, company_id: row.company_id, company_name: row.company_name, live: row.status === "connected" }} ask={ask as Ask} /> : null}
    </>
  );
}
