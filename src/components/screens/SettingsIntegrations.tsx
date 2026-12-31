"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSlackReady } from "../Db";
import { askConfirm } from "../Dialogs";
import { Activity, Bell, Building, Check, CircleDashed, Hash, Key, LinkIcon, List, MoreHorizontal, Pause, Pencil, Play, Plus, PullRequest, Refresh, Send, SlackLogo, Trash, Webhook } from "../Icons";
import { Modal } from "../Overlay";
import { Menu } from "../RecordBits";
import { Select } from "../Select";
import { Sheet } from "../Sheet";
import { Badge, Button, Checkbox, CopyButton, ErrorNote, Field, Input, Loading, must, Property, quiet, Section, Stat, StatStrip, useApp, useLoad } from "../ui";
import { notify } from "../Undo";
import { EVENTS, hostOf, pathOf, PROBLEM, type EventType, type Problem } from "@/lib/events";
import { fmtDate } from "@/lib/format";
import { saveError } from "./shared";
import { useIntegrations, type IntegrationAnswer } from "./useIntegrations";

type Hook = { id: string; kind: "web" | "slack"; types: EventType[]; active: boolean; problem: Problem | null; url: string | null; old_until: string | null; team: string | null; channel_id: string | null; channel_name: string | null };
type Run = (step: string, more?: object, key?: string) => Promise<IntegrationAnswer>;

const eventsWords = (types: EventType[]) => (types.length === EVENTS.length ? "All events" : types.length === 1 ? EVENTS.find((e) => e.value === types[0])!.label : `${types.length} events`);
const statusOf = (h: Hook): { tone: "green" | "amber" | "red" | "gray"; label: string } =>
  h.problem === "failing" || h.problem === "gone" ? { tone: "red", label: "Turned off" } : h.problem ? { tone: "amber", label: PROBLEM[h.problem] } : h.kind === "slack" && !h.channel_id ? { tone: "amber", label: "Channel required" } : h.active ? { tone: "green", label: "Active" } : { tone: "gray", label: "Paused" };

/** Other apps that hear about what happens here: a Slack channel, and web addresses. */
export function Integrations() {
  const { sb, ws } = useApp();
  const router = useRouter();
  const slack = useSlackReady();
  const ask = useIntegrations();
  const [attempt] = useState(() => new URLSearchParams(window.location.search).get("slack"));
  const [busy, setBusy] = useState(attempt ? "finish" : "");
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const rec = useLoad(async () => {
    const count = (state: string) => sb.from("deliveries").select("id", { count: "exact", head: true }).eq("workspace_id", ws.id).eq("state", state);
    const [hooks, sent, waiting, failed] = await Promise.all([sb.from("hooks").select("id, kind, types, active, problem, url, old_until, team, channel_id, channel_name").eq("workspace_id", ws.id).order("created_at"), count("sent"), count("waiting"), count("failed")]);
    return { hooks: must(hooks) as Hook[], sent: sent.count ?? 0, waiting: waiting.count ?? 0, failed: failed.count ?? 0 };
  }, `${ws.id}:hooks`);

  // Back from the sign-in. The address is cleaned first: it works once.
  const back = useRef(false);
  useEffect(() => {
    if (!attempt || back.current) return;
    back.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    void ask("slack_finish", { attempt }).then((r) => {
      setBusy("");
      setError(r.error ?? "");
      rec.reload();
    });
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** One step at a time, with its button busy. */
  const run: Run = async (step, more = {}, key = step) => {
    if (busy) return { error: "" };
    setBusy(key);
    setError("");
    const r = await ask(step, more);
    if (r.url && !r.error) {
      window.location.assign(r.url);
      return r;
    }
    setBusy("");
    rec.reload();
    return r;
  };
  async function test(h: Hook) {
    const r = await run("test", { id: h.id }, `test:${h.id}`);
    notify(r.error ?? (r.state === "sent" ? "Test delivered" : `Test failed. ${r.note ?? ""}`));
  }
  async function flip(h: Hook) {
    const r = await run("switch", { id: h.id, active: !h.active }, `switch:${h.id}`);
    notify(r.error ?? (h.active ? "Paused" : "Resumed"));
  }
  async function remove(h: Hook) {
    const name = h.kind === "slack" ? "Slack" : hostOf(h.url!);
    if (!(await askConfirm(h.kind === "slack" ? "Disconnect Slack?" : `Delete the webhook for ${name}?`, { body: h.kind === "slack" ? undefined : "Its delivery history is deleted as well.", ok: h.kind === "slack" ? "Disconnect" : "Delete", danger: true }))) return;
    const r = await run("remove", { id: h.id }, `remove:${h.id}`);
    if (r.error) notify(r.error);
  }

  const hooks = rec.data?.hooks;
  const channel = hooks?.find((h) => h.kind === "slack");
  const web = hooks?.filter((h) => h.kind === "web") ?? [];
  const list = (view?: string) => router.push(`/settings/integrations/deliveries${view ? `?view=${view}` : ""}`);
  const shown = web.find((h) => h.id === open);
  return (
    <>
      {rec.error ? <ErrorNote message={rec.error} /> : null}
      {slack || channel ? (
        <Section
          icon={<SlackLogo size={16} />}
          label="Slack"
          actions={
            channel && busy !== "finish" ? (
              <>
                {channel.problem === "signed_out" ? (
                  <Button busy={busy === "slack_connect"} disabled={!!busy} onClick={() => void run("slack_connect").then((r) => setError(r.error ?? ""))}>
                    <Refresh size={14} /> Reconnect
                  </Button>
                ) : channel.channel_id ? (
                  <Button variant="ghost" busy={busy === `test:${channel.id}`} disabled={!!busy} onClick={() => void test(channel)}>
                    <Send size={14} /> Send test
                  </Button>
                ) : null}
                <Menu
                  label="More"
                  icon={<MoreHorizontal size={16} />}
                  items={[
                    ...(channel.channel_id && !channel.problem ? [{ label: channel.active ? "Pause" : "Resume", icon: channel.active ? <Pause size={14} /> : <Play size={14} />, onClick: () => void flip(channel) }] : []),
                    { label: "Disconnect", icon: <Trash size={14} />, danger: true, onClick: () => void remove(channel) },
                  ]}
                />
              </>
            ) : null
          }
        >
          {!hooks || busy === "finish" ? (
            rec.error ? null : <Loading />
          ) : channel ? (
            <SlackChannel key={`${channel.id}${channel.team}${channel.channel_id}${channel.problem}`} h={channel} ask={ask} onSaved={rec.reload} />
          ) : (
            <Offer title="Channel messages" text="Quotes, payments and new clients in one channel">
              <Button variant="ghost" busy={busy === "slack_connect"} disabled={!!busy} onClick={() => void run("slack_connect").then((r) => setError(r.error ?? ""))}>
                <LinkIcon size={14} /> Connect
              </Button>
            </Offer>
          )}
          {error ? <div className="mt-2"><ErrorNote message={error} /></div> : null}
        </Section>
      ) : null}

      <Section
        icon={<Webhook />}
        label="Webhooks"
        count={web.length}
        actions={
          web.length ? (
            <Button variant="plain" onClick={() => setOpen("new")}>
              <Plus size={14} /> New webhook
            </Button>
          ) : null
        }
      >
        {!hooks ? (
          rec.error ? null : <Loading />
        ) : web.length ? (
          <Sheet
            label="Webhooks"
            min={480}
            lines={3}
            cols={[{ label: "Address", icon: <LinkIcon /> }, { label: "Events", icon: <Bell />, width: 140 }, { label: "Status", icon: <CircleDashed />, width: 112 }, { label: "Actions", hideLabel: true, width: 48 }]}
            rows={web.map((h) => ({
              key: h.id,
              open: () => setOpen(h.id),
              cells: [
                <span key="a" className="wrap-anywhere">{hostOf(h.url!)}<span className="font-normal text-faint">{pathOf(h.url!)}</span></span>,
                eventsWords(h.types),
                <Badge key="s" tone={statusOf(h).tone}>{statusOf(h).label}</Badge>,
                <Menu
                  key="m"
                  label={`Actions for ${hostOf(h.url!)}`}
                  icon={<MoreHorizontal size={16} />}
                  items={[
                    { label: "Edit", icon: <Pencil size={14} />, onClick: () => setOpen(h.id) },
                    { label: "Send test", icon: <Send size={14} />, onClick: () => void test(h) },
                    { label: h.active ? "Pause" : "Resume", icon: h.active ? <Pause size={14} /> : <Play size={14} />, onClick: () => void flip(h) },
                    { label: "Delete", icon: <Trash size={14} />, danger: true, onClick: () => void remove(h) },
                  ]}
                />,
              ],
            }))}
          />
        ) : (
          <Offer title="Signed requests" text="Zapier, Make, n8n or your own server">
            <Button variant="ghost" onClick={() => setOpen("new")}>
              <Plus size={14} /> New webhook
            </Button>
          </Offer>
        )}
      </Section>

      <GitHub />

      {hooks?.length ? (
        <Section icon={<Activity />} label="Deliveries">
          <StatStrip cols={3} className="mt-3 !grid-cols-3">
            <Stat label="Delivered" value={rec.data!.sent} onClick={() => list("delivered")} />
            <Stat label="Pending" value={rec.data!.waiting} onClick={() => list("pending")} />
            <Stat label="Failed" value={rec.data!.failed} tone={rec.data!.failed ? "red" : undefined} onClick={() => list("failed")} />
          </StatStrip>
          <div className="mt-3">
            <Button variant="ghost" onClick={() => list()}>
              <List size={14} /> View all deliveries
            </Button>
          </div>
        </Section>
      ) : null}
      {open === "new" || shown ? <WebhookDialog key={shown?.id ?? "new"} h={shown} ask={ask} onMade={(id) => { rec.reload(); setOpen(id); }} onSaved={rec.reload} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

type Git = { heard_at: string | null };
/** Pull requests on the tasks they name. GitHub sends them to an address of ours, signed. */
function GitHub() {
  const { sb, ws } = useApp();
  const [open, setOpen] = useState(false);
  const rec = useLoad(async () => ({ now: (must(await sb.from("github").select("heard_at").eq("workspace_id", ws.id)) as Git[])[0] }), `${ws.id}:github`);
  const g = rec.data?.now;
  async function off() {
    if (!(await askConfirm("Disconnect GitHub?", { body: "Pull requests that are on tasks stay there and don't change anymore. You can delete the webhook on GitHub too.", ok: "Disconnect", danger: true }))) return;
    const { error } = await sb.rpc("github_off", { p_ws: ws.id });
    if (error) notify(saveError(error.message));
    rec.reload();
  }
  return (
    <Section icon={<PullRequest />} label="GitHub" actions={g ? <Menu label="More for GitHub" icon={<MoreHorizontal size={16} />} items={[{ label: "Address and secret", icon: <Key size={14} />, onClick: () => setOpen(true) }, { label: "Disconnect", icon: <Trash size={14} />, danger: true, onClick: () => void off() }]} /> : null}>
      {rec.error ? <ErrorNote message={rec.error} /> : !rec.data ? <Loading /> : (
        <Offer title="Pull requests on tasks" text={g ? "A pull request shows on every task whose code is in its title, branch or text. To move tasks with it, add an automation in the project." : "See the pull requests of a task, and move it when they open and merge"}>
          {g ? <Badge tone={g.heard_at ? "green" : "amber"}>{g.heard_at ? "Connected" : "Waiting"}</Badge> : <Button variant="ghost" onClick={() => setOpen(true)}><LinkIcon size={14} /> Connect</Button>}
        </Offer>
      )}
      {open ? <GitHubDialog onClose={() => { setOpen(false); rec.reload(); }} /> : null}
    </Section>
  );
}
function GitHubDialog({ onClose }: { onClose: () => void }) {
  const { sb, ws } = useApp();
  const [busy, setBusy] = useState(false);
  const rec = useLoad(async () => must(await sb.rpc("github_on", { p_ws: ws.id })) as { id: string; secret: string }, `${ws.id}:github:secret`);
  const heard = useLoad(async () => (must(await sb.from("github").select("heard_at").eq("workspace_id", ws.id)) as Git[])[0]?.heard_at ?? null, `${ws.id}:github:heard`);
  const reload = heard.reload, waits = !heard.data;
  useEffect(() => { if (!waits) return; const t = setInterval(reload, 3000); return () => clearInterval(t); }, [waits, reload]);
  async function fresh() {
    if (busy || !(await askConfirm("Make a new secret?", { body: "The current one stops working at once. Put the new one on GitHub.", ok: "Make a new one" }))) return;
    setBusy(true);
    const { error } = await sb.rpc("github_on", { p_ws: ws.id, p_new: true });
    setBusy(false);
    if (error) return notify(saveError(error.message));
    rec.reload();
    reload();
  }
  const copy = (label: string, value: string) => <Field label={label}><span className="flex items-center gap-2"><Input readOnly aria-label={label} value={value} onFocus={(e) => e.target.select()} /><CopyButton text={value} label={`Copy ${label.toLowerCase()}`} /></span></Field>;
  return (
    <Modal title="Connect GitHub" onClose={onClose} footer={<><Button variant="ghost" busy={busy} disabled={!rec.data} onClick={() => void fresh()}><Key size={14} /> New secret</Button><Button onClick={onClose}>Done</Button></>}>
      {rec.error ? <ErrorNote message={rec.error} /> : !rec.data ? <Loading /> : (
        <div className="space-y-4 text-[13px]">
          <ol className="list-decimal space-y-1 pl-5">
            <li>On GitHub, open the settings of your repository or organization, then Webhooks, then Add webhook.</li>
            <li>Paste the address and the secret below, and pick <span className="font-medium">application/json</span>.</li>
            <li>Pick <span className="font-medium">Let me select individual events</span>, tick only <span className="font-medium">Pull requests</span>, and save.</li>
          </ol>
          {copy("Payload URL", `${window.location.origin}/api/github/${rec.data.id}`)}
          {copy("Secret", rec.data.secret)}
          <p role="status" className="flex items-center gap-2"><Badge tone={heard.data ? "green" : "amber"}>{heard.data ? "Connected" : "Waiting"}</Badge><span className="text-muted">{heard.data ? "GitHub got through." : "GitHub says hello as soon as you save the webhook."}</span></p>
        </div>
      )}
    </Modal>
  );
}

/** Something that can be set up, with its one button. */
const Offer = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) => (
  <div className="mt-1 flex min-h-14 items-center gap-3 py-2">
    <span className="min-w-0 flex-1">
      <span className="block font-medium">{title}</span>
      <span className="block text-muted">{text}</span>
    </span>
    {children}
  </div>
);

/** Which events, as two short columns of checkboxes. */
function EventPicker({ value, onChange }: { value: EventType[]; onChange: (v: EventType[]) => void }) {
  const all = value.length === EVENTS.length;
  return (
    <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
      <label className="flex min-h-8 cursor-pointer items-center gap-2 font-medium sm:col-span-2">
        <Checkbox checked={all} indeterminate={value.length > 0} onChange={() => onChange(all ? [] : EVENTS.map((e) => e.value))} /> All events
      </label>
      {EVENTS.map((e) => (
        <label key={e.value} className="flex min-h-8 cursor-pointer items-center gap-2">
          <Checkbox checked={value.includes(e.value)} onChange={(on) => onChange(EVENTS.map((x) => x.value).filter((x) => (x === e.value ? on : value.includes(x))))} /> {e.label}
        </label>
      ))}
    </div>
  );
}
const sameTypes = (a: EventType[], b: EventType[]) => a.length === b.length && a.every((x) => b.includes(x));

function SlackChannel({ h, ask, onSaved }: { h: Hook; ask: ReturnType<typeof useIntegrations>; onSaved: () => void }) {
  const { ws } = useApp();
  const [picked, setPicked] = useState(h.problem === "channel" ? "" : (h.channel_id ?? ""));
  const [types, setTypes] = useState(h.types);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lost = h.problem === "signed_out";
  const channels = useLoad(async () => {
    if (lost) return [];
    const r = await ask("slack_channels");
    if (r.error) throw new Error(r.error);
    return r.channels ?? [];
  }, `${ws.id}:slack:${h.team}:${lost}`);
  const options = channels.data ?? [];
  const known = h.channel_id && h.channel_name && !options.some((c) => c.id === h.channel_id) && h.problem !== "channel" ? [{ id: h.channel_id, name: h.channel_name, private: false }] : [];
  const same = picked === (h.channel_id ?? "") && sameTypes(types, h.types) && !h.problem;
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    const r = await ask("slack_save", { channel: picked, types });
    setBusy(false);
    if (r.error) return setError(r.error);
    notify("Slack saved");
    onSaved();
  }
  const { tone, label } = statusOf(h);
  return (
    <div className="mt-1 space-y-0.5">
      <Property icon={<Building />} label="Workspace">
        <span className="px-2 py-1.5 wrap-anywhere">{h.team}</span>
      </Property>
      <Property icon={<CircleDashed />} label="Status">
        <span className="px-2"><Badge tone={tone}>{label}</Badge></span>
      </Property>
      <Property icon={<Hash />} label="Channel" error={channels.error || undefined}>
        {lost ? (
          <span className="px-2 py-1.5">{h.channel_name ? `#${h.channel_name}` : "Not chosen"}</span>
        ) : (
          <Select className={quiet} ariaLabel="Channel" placeholder={channels.data || channels.error ? "Choose a channel" : "Loading channels"} value={picked} onChange={setPicked} options={[...known, ...options].map((c) => ({ value: c.id, label: `#${c.name}${c.private ? " (private)" : ""}` }))} />
        )}
      </Property>
      {lost ? null : (
        <Property icon={<Bell />} label="Events">
          <div className="px-2"><EventPicker value={types} onChange={setTypes} /></div>
        </Property>
      )}
      {error ? <div className="pt-2"><ErrorNote message={error} /></div> : null}
      {same || lost ? null : (
        <div className="flex justify-end pt-2">
          <Button busy={busy} disabled={!picked || !types.length} onClick={() => void save()}>
            <Check size={14} /> Save changes
          </Button>
        </div>
      )}
    </div>
  );
}

/** A new webhook, or one that's there. After it's made the same dialog shows its secret. */
function WebhookDialog({ h, ask, onMade, onSaved, onClose }: { h?: Hook; ask: ReturnType<typeof useIntegrations>; onMade: (id: string) => void; onSaved: () => void; onClose: () => void }) {
  const { sb } = useApp();
  const [url, setUrl] = useState(h?.url ?? "");
  const [types, setTypes] = useState<EventType[]>(h?.types ?? EVENTS.map((e) => e.value));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const secret = useLoad(async () => (h ? (must(await sb.rpc("hook_secret", { p_id: h.id })) as string) : null), `hook:${h?.id ?? "new"}:secret`);
  const same = !!h && url.trim() === h.url && sameTypes(types, h.types);
  async function save() {
    if (busy) return;
    setBusy("save");
    setError("");
    const r = await ask("save", { id: h?.id, url, types });
    setBusy("");
    if (r.error) return setError(r.error);
    if (!h) return onMade(r.id!);
    notify("Webhook saved");
    onSaved();
    onClose();
  }
  async function test() {
    if (busy || !h) return;
    setBusy("test");
    setError("");
    const r = await ask("test", { id: h.id });
    setBusy("");
    onSaved();
    if (r.error || r.state !== "sent") setError(r.error ?? `Test failed. ${r.note ?? ""}`);
    else notify("Test delivered");
  }
  async function replace() {
    if (busy || !h || !(await askConfirm("Replace the signing secret?", { body: "The current secret keeps working for 24 hours.", ok: "Replace" }))) return;
    setBusy("secret");
    const r = await ask("secret", { id: h.id });
    setBusy("");
    if (r.error) return setError(r.error);
    secret.reload();
    onSaved();
  }
  return (
    <Modal
      title={h ? "Webhook" : "New webhook"}
      onClose={onClose}
      locked={!!busy}
      submit
      footer={
        <>
          {h ? (
            <Button variant="ghost" busy={busy === "test"} disabled={!!busy || !same} onClick={() => void test()}>
              <Send size={14} /> Send test
            </Button>
          ) : null}
          {same ? (
            <Button onClick={onClose}><Check size={14} /> Done</Button>
          ) : (
            <Button busy={busy === "save"} disabled={!url.trim() || !types.length || !!busy} onClick={() => void save()}>
              <Check size={14} /> {h ? "Save changes" : "Create webhook"}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {h?.problem ? <ErrorNote message={PROBLEM[h.problem]} /> : null}
        <Field icon={<LinkIcon />} label="Address" error={error}>
          <Input type="url" inputMode="url" autoFocus={!h} autoComplete="off" spellCheck={false} placeholder="https://" aria-label="Address" value={url} onChange={(e) => { setUrl(e.target.value); setError(""); }} />
        </Field>
        <Field icon={<Bell />} label="Events">
          <EventPicker value={types} onChange={setTypes} />
        </Field>
        {h ? (
          <Field icon={<Key />} label="Signing secret" aside={secret.data ? <CopyButton text={secret.data} label="Copy secret" /> : undefined}>
            <div className="flex items-center gap-2 rounded-md bg-hover py-1 pr-1 pl-3">
              <code className="min-w-0 flex-1 font-mono text-[12px] wrap-anywhere select-all">{secret.data ?? (secret.error || "…")}</code>
              <Button variant="plain" busy={busy === "secret"} disabled={!!busy} onClick={() => void replace()}>
                <Refresh size={14} /> Replace
              </Button>
            </div>
            {h.old_until ? <p className="mt-1 text-[12px] text-muted">Previous secret valid until {fmtDate(h.old_until)}</p> : null}
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}
