"use client";

import { useState } from "react";
import { useOpened } from "../useOpened";
import { newRecord } from "../boardBits";
import { listSaver } from "../FieldColumns";
import { Briefcase, Mail, Phone, Plus, Users } from "../Icons";
import { applyView, countOf, ListTable, useViews, ViewBar, type Column } from "../ListTools";
import { allRows, deleteRecords, peopleMayGo, type RecordName } from "../Records";
import { Avatar, Button, ErrorNote, Loading, Page, Soft, useApp, useLoad } from "../ui";
import { deleteLater, useHidden } from "../Undo";
import { RecordSheet } from "./RecordSheet";
import { NewField } from "./NewField";
import { blank, lastColumns, NewRecord, useAddRows, useClientColumn, useFields } from "./shared";

type Person = { id: string; name: string; email: string | null; phone: string | null; title: string | null; owner_id: string | null; fields: Record<string, unknown> | null; created_at: string; companies: RecordName | null };

export function PeopleScreen() {
  const { sb, ws } = useApp();
  const [adding, setAdding] = useState(false);
  const [field, setField] = useState(false);
  const [openId, setOpenId] = useOpened();
  const list = useLoad(
    () => allRows<Person>((a, b) => sb.from("contacts").select("id, name, email, phone, title, owner_id, fields, created_at, companies(id, name)").eq("workspace_id", ws.id).order("created_at").order("id").range(a, b)),
    `${ws.id}:people`,
    `scr:${ws.id}:people`,
  );
  const f = useFields("person");
  const save = listSaver<Person>(sb, "person", list);
  const add = useAddRows("person", "people", list);
  const client = useClientColumn(list, save);
  const v = useViews(sb, ws.id, "person");
  const text = (key: "email" | "phone" | "title", label: string, icon: React.ReactNode, hide = false): Column<Person> => ({
    key,
    label,
    type: "text",
    icon,
    hide,
    width: key === "email" ? 250 : undefined,
    edit: { type: key === "title" ? "text" : key, value: (p) => p[key], save: (p, x) => save(p, key, x, "row") },
    fresh: { key },
    get: (p) => p[key],
    render: (p) => (p[key] ? <span className="wrap-anywhere"><Soft text={p[key]} /></span> : blank),
  });
  const columns: Column<Person>[] = [
    {
      key: "name",
      label: "Person",
      type: "text",
      first: true,
      icon: <Users size={13} />,
      fresh: { key: "name", edit: { type: "text" } },
      get: (p) => p.name,
      render: (p) => (
        <span className="flex items-center gap-2 font-medium">
          <Avatar label={p.name} size={16} />
          <span className="min-w-0 wrap-anywhere">{p.name}</span>
        </span>
      ),
    },
    client,
    text("email", "Email", <Mail size={13} />),
    text("title", "Job title", <Briefcase size={13} />),
    text("phone", "Phone", <Phone size={13} />),
    ...lastColumns<Person>(f, save),
  ];
  const hidden = useHidden();
  const all = list.data?.filter((p) => !hidden.has(p.id)) ?? null;
  const rows = all ? applyView(all, columns, v.config) : null;
  const button = (
    <Button onClick={() => setAdding(true)}>
      <Plus size={14} /> New person
    </Button>
  );
  return (
    <Page icon={<Users size={14} />} title="People" flush actions={button} toolbar={<ViewBar columns={columns} v={v} base={all ?? undefined} count={rows?.length} noun="people" />}>
      {list.error || f.error ? (
        <div className="p-4">
          <ErrorNote message={list.error || f.error} />
        </div>
      ) : null}
      {!all || !rows ? (
        list.error ? null : <Loading shape="table" />
      ) : (
        <ListTable
          columns={columns}
          base={all}
          rows={rows}
          v={v}
          noun="people"
          openId={openId}
          onOpen={(p) => setOpenId(p.id)}
          onNew={() => setAdding(true)}
          onAdd={add}
          onRename={(p, name) => save(p, "name", name, "row")}
          onCustomize={ws.role === "member" ? undefined : () => setField(true)}
          onQuickCreate={(name) => newRecord(sb, ws.id, "person", { name })}
          onDelete={async (ids) => { if (await peopleMayGo(sb, ids)) deleteLater(`Deleted ${countOf(ids.length, "people")}`, ids, () => deleteRecords(sb, "person", ids), list.reload); }}
        />
      )}
      {field ? <NewField kind="person" fields={f.attrs} onClose={() => setField(false)} onMade={() => { setField(false); f.reload(); }} /> : null}
      {adding ? <NewRecord type="person" onClose={() => setAdding(false)} onMade={() => { setAdding(false); list.reload(); }} /> : null}
      {openId ? <RecordSheet key={openId} type="person" id={openId} onClose={() => setOpenId(null)} onChanged={list.reload} /> : null}
    </Page>
  );
}
