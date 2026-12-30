"use client";

import { mergeAttributes, Node, type Editor, type JSONContent, type Range } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Mention from "@tiptap/extension-mention";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { PluginKey } from "@tiptap/pm/state";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type NodeViewProps } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionOptions, type SuggestionProps } from "@tiptap/suggestion";
import { useEffect, useRef, useState } from "react";
import { askText } from "../Dialogs";
import { Floating, OnTop } from "../Floating";
import { AlignLeft, Bold, Code, Heading, Italic, LinkIcon, List, ListOrdered, Minus, Picture, Quotation, Strike, TableIcon, TickBox, Trash } from "../Icons";
import { Avatar } from "../ui";
import { notify } from "../Undo";
import { MENU_ROW } from "../CellPicker";
import { isBlank, linkTo, plainDoc, type Doc } from "@/lib/rich";
import type { Mate } from "@/lib/projects";
import { plainError } from "@/lib/plainError";
import { RichPicture } from "./Picture";

export type RichProps = {
  /** What it starts with. A new `at` puts in a new text, like someone else's newer one. */
  doc: Doc | null;
  text?: string;
  at?: string | number;
  label: string;
  placeholder?: string;
  people: Mate[];
  className?: string;
  autoFocus?: boolean;
  readOnly?: boolean;
  onChange: (doc: Doc | null) => void;
  onBlur?: () => void;
  /** Cmd or Ctrl and Enter. */
  onSubmit?: () => void;
  /** Saves a picture and gives back its id. Without it, the text takes none. */
  onPicture?: (file: File) => Promise<string>;
};

type Row = { key: string; label: string; look: React.ReactNode; words: string; run: (e: Editor, at: Range) => void };
type Open = { rows: Row[]; hot: number; rect: DOMRect | null; pick: (r: Row) => void; label: string };

/** A picture, which is one of the task's files. */
const PictureNode = Node.create({
  name: "picture",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes: () => ({ file: { default: null, parseHTML: (el) => el.getAttribute("data-file"), renderHTML: (a) => ({ "data-file": a.file as string }) }, alt: { default: "" } }),
  parseHTML: () => [{ tag: "img[data-file]" }],
  renderHTML: ({ HTMLAttributes }) => ["img", mergeAttributes(HTMLAttributes)],
  addNodeView: () => ReactNodeViewRenderer(({ node }: NodeViewProps) => <NodeViewWrapper><RichPicture file={String(node.attrs.file)} alt={String(node.attrs.alt)} /></NodeViewWrapper>),
});

const block = (key: string, label: string, icon: React.ReactNode, words: string, go: (c: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>): Row => ({ key, label, words, look: <><span className="text-faint">{icon}</span> {label}</>, run: (e, at) => void go(e.chain().focus().deleteRange(at)).run() });
const BLOCKS: Row[] = [
  block("text", "Text", <AlignLeft size={14} />, "paragraph plain", (c) => c.setParagraph()),
  block("h1", "Large heading", <Heading size={14} />, "h1 title", (c) => c.setNode("heading", { level: 1 })),
  block("h2", "Medium heading", <Heading size={13} />, "h2", (c) => c.setNode("heading", { level: 2 })),
  block("h3", "Small heading", <Heading size={12} />, "h3", (c) => c.setNode("heading", { level: 3 })),
  block("list", "Bulleted list", <List size={14} />, "ul points", (c) => c.toggleBulletList()),
  block("numbers", "Numbered list", <ListOrdered size={14} />, "ol steps", (c) => c.toggleOrderedList()),
  block("checks", "Checklist", <TickBox size={14} />, "todo tasks boxes", (c) => c.toggleTaskList()),
  block("table", "Table", <TableIcon size={14} />, "grid rows columns", (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })),
  block("quote", "Quote", <Quotation size={14} />, "blockquote", (c) => c.toggleBlockquote()),
  block("code", "Code", <Code size={14} />, "pre snippet", (c) => c.toggleCodeBlock()),
  block("line", "Divider", <Minus size={14} />, "line rule separator", (c) => c.setHorizontalRule()),
];

export default function RichEditor({ doc, text = "", at, label, placeholder, people, className = "", autoFocus = false, readOnly = false, onChange, onBlur, onSubmit, onPicture }: RichProps) {
  const [menu, setMenu] = useState<Open | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const spot = useRef<HTMLSpanElement>(null);
  const live = useRef({ people, onChange, onBlur, onSubmit, onPicture, menu });
  useEffect(() => { live.current = { people, onChange, onBlur, onSubmit, onPicture, menu }; });

  // One menu for both "/" and "@": the library finds what's being typed, and this draws it.
  // eslint-disable-next-line react-hooks/refs -- only read while someone types, never while it draws
  const [{ extensions }] = useState(() => {
    const draw = (title: string): SuggestionOptions<Row, Row>["render"] => () => {
      let now: Open | null = null;
      const put = (o: Open | null) => { now = o; live.current.menu = o; setMenu(o); };
      const from = (p: SuggestionProps<Row, Row>, hot: number) => put(p.items.length ? { rows: p.items, hot: Math.min(hot, p.items.length - 1), rect: p.clientRect?.() ?? null, pick: p.command, label: title } : null);
      return {
        onStart: (p) => from(p, 0),
        onUpdate: (p) => from(p, 0),
        onExit: () => put(null),
        onKeyDown: ({ event }: SuggestionKeyDownProps) => {
          if (!now) return false;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { put({ ...now, hot: (now.hot + (event.key === "ArrowDown" ? 1 : now.rows.length - 1)) % now.rows.length }); return true; }
          if ((event.key === "Enter" && !event.metaKey && !event.ctrlKey) || event.key === "Tab") { now.pick(now.rows[now.hot]!); return true; }
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); put(null); return true; }
          return false;
        },
      };
    };
    const slash = new PluginKey("slash");
    return {
      extensions: [
        StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: true, autolink: true, defaultProtocol: "https", isAllowedUri: (u) => !!linkTo(u ?? "") } }),
        TaskList,
        TaskItem.configure({ nested: true }),
        TableKit.configure({ table: { resizable: true, cellMinWidth: 72 } }),
        PictureNode,
        Placeholder.configure({ placeholder: placeholder ?? "", showOnlyWhenEditable: false }),
        Mention.configure({
          HTMLAttributes: { class: "mention" },
          renderText: ({ node }) => `@${String(node.attrs.label)}`,
          suggestion: {
            char: "@",
            items: ({ query }: { query: string }) => live.current.people.filter((m) => m.label.toLowerCase().includes(query.toLowerCase())).slice(0, 6).map((m) => ({ key: m.value, label: m.label, words: "", look: <><Avatar label={m.label} size={18} /> <span className="wrap-anywhere">{m.label}</span></>, run: (e: Editor, r: Range) => void e.chain().focus().insertContentAt(r, [{ type: "mention", attrs: { id: m.value, label: m.label } }, { type: "text", text: " " }]).run() })),
            command: ({ editor, range, props }: { editor: Editor; range: Range; props: Row }) => props.run(editor, range),
            render: draw("Teammates") as never,
          } as never,
        }),
        Node.create({
          name: "slash",
          addProseMirrorPlugins() {
            return [
              Suggestion<Row, Row>({
                editor: this.editor,
                pluginKey: slash,
                char: "/",
                items: ({ query }) => {
                  const q = query.toLowerCase();
                  const pic: Row[] = live.current.onPicture ? [{ key: "picture", label: "Picture", words: "image photo screenshot", look: <><span className="text-faint"><Picture size={14} /></span> Picture</>, run: (e, r) => { e.chain().focus().deleteRange(r).run(); file.current?.click(); } }] : [];
                  return [...BLOCKS, ...pic].filter((b) => !q || b.label.toLowerCase().includes(q) || b.words.split(" ").some((w) => w.startsWith(q)));
                },
                command: ({ editor, range, props }) => props.run(editor, range),
                allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
                render: draw("Insert"),
              }),
            ];
          },
        }),
      ],
    };
  });

  const start = doc ?? plainDoc(text);
  const editor = useEditor({
    extensions,
    content: start as JSONContent | null,
    editable: !readOnly,
    autofocus: autoFocus ? "end" : false,
    immediatelyRender: false,
    editorProps: {
      attributes: { "aria-label": label, role: "textbox", "aria-multiline": "true", class: `rich ${className}` },
      handleKeyDown: (_, e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && live.current.onSubmit) { e.preventDefault(); e.stopPropagation(); live.current.onSubmit(); return true; }
        return false;
      },
      // Excel and Word also copy a picture of the text. The text is what's meant.
      handlePaste: (_, e) => !e.clipboardData?.getData("text/plain").trim() && take(e.clipboardData?.files),
      handleDrop: (v, e) => take((e as DragEvent).dataTransfer?.files, v.posAtCoords({ left: (e as DragEvent).clientX, top: (e as DragEvent).clientY })?.pos),
    },
    onUpdate: ({ editor: e }) => { const d = e.getJSON() as Doc; live.current.onChange(isBlank(d) ? null : d); },
    onBlur: () => live.current.onBlur?.(),
  });
  // The file input, paste and drop all end here.
  const box = useRef<Editor | null>(null);
  useEffect(() => { box.current = editor; }, [editor]);
  function take(files: FileList | null | undefined, pos?: number): boolean {
    const pics = [...(files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (!pics.length || !live.current.onPicture) return false;
    void (async () => {
      for (const f of pics) {
        try {
          const id = await live.current.onPicture!(f);
          const e = box.current;
          if (!e || e.isDestroyed) return;
          e.chain().focus().insertContentAt(Math.min(pos ?? e.state.selection.to, e.state.doc.content.size), { type: "picture", attrs: { file: id, alt: f.name.slice(0, 200) } }).run();
        } catch (err) {
          notify(plainError(err, `Couldn't add ${f.name}`));
        }
      }
    })();
    return true;
  }
  const was = useRef(at);
  useEffect(() => {
    if (!editor || was.current === at) return;
    was.current = at;
    editor.commands.setContent((doc ?? plainDoc(text) ?? { type: "doc", content: [{ type: "paragraph" }] }) as JSONContent, { emitUpdate: false });
  }, [editor, at, doc, text]);
  useEffect(() => { editor?.setEditable(!readOnly, false); }, [editor, readOnly]);

  return (
    <div className="relative">
      <EditorContent editor={editor} />
      {editor && !readOnly ? <Tools editor={editor} /> : null}
      {menu?.rect ? (
        <>
          <OnTop><span ref={spot} aria-hidden className="pointer-events-none fixed w-0" style={{ left: menu.rect.left, top: menu.rect.top, height: menu.rect.height }} /></OnTop>
          <Floating key={`${menu.rect.left}:${menu.rect.top}:${menu.rows.length}`} anchor={spot} placement="bottom-start" onClose={() => setMenu(null)} role="listbox" aria-label={menu.label} maxHeight={288} className="w-60 overflow-y-auto rounded-lg bg-panel p-1 shadow-pop">
            {menu.rows.map((r, i) => (
              <div key={r.key} ref={(el) => { if (el && i === menu.hot) el.scrollIntoView({ block: "nearest" }); }} role="option" aria-selected={i === menu.hot} onMouseDown={(e) => { e.preventDefault(); menu.pick(r); }} onMouseMove={() => i !== menu.hot && setMenu({ ...menu, hot: i })} className={`${MENU_ROW} cursor-pointer ${i === menu.hot ? "bg-hover" : ""}`}>
                {r.look}
              </div>
            ))}
          </Floating>
        </>
      ) : null}
      <input ref={file} type="file" accept="image/*" multiple hidden aria-label="Pictures" onChange={(e) => { take(e.target.files); e.target.value = ""; }} />
    </div>
  );
}

/** What shows over picked words, and over a table while the cursor is in it. */
function Tools({ editor }: { editor: Editor }) {
  const on = useEditorState({ editor, selector: ({ editor: e }) => ({ bold: e.isActive("bold"), italic: e.isActive("italic"), strike: e.isActive("strike"), code: e.isActive("code"), link: e.isActive("link") }) });
  const tool = (label: string, icon: React.ReactNode, run: () => void, pressed = false) => (
    <button key={label} type="button" aria-label={label} title={label} aria-pressed={pressed} onMouseDown={(e) => e.preventDefault()} onClick={run} className={`flex h-7 min-w-7 items-center justify-center gap-1 rounded-md px-1.5 text-[12px] hover:bg-hover ${pressed ? "bg-pressed text-ink" : "text-muted"}`}>{icon}</button>
  );
  const go = () => editor.chain().focus();
  async function link() {
    if (editor.isActive("link")) return void go().extendMarkRange("link").unsetLink().run();
    const { from, to } = editor.state.selection;
    const typed = await askText("Link", { placeholder: "https://", ok: "Add" });
    if (!typed) return;
    const href = linkTo(typed);
    if (!href) return notify("Enter a web or email address");
    go().setTextSelection({ from, to }).setLink({ href }).run();
  }
  const bar = "flex items-center gap-0.5 rounded-lg bg-panel p-1 shadow-pop";
  return (
    <>
      <BubbleMenu editor={editor} pluginKey="words" shouldShow={({ editor: e, state }) => e.isEditable && !state.selection.empty && !e.isActive("picture") && !e.isActive("codeBlock") && state.doc.textBetween(state.selection.from, state.selection.to).trim() !== ""} className="z-[90]">
        <div className={bar} role="toolbar" aria-label="Formatting">
          {tool("Bold", <Bold size={14} />, () => void go().toggleBold().run(), on.bold)}
          {tool("Italic", <Italic size={14} />, () => void go().toggleItalic().run(), on.italic)}
          {tool("Strikethrough", <Strike size={14} />, () => void go().toggleStrike().run(), on.strike)}
          {tool("Code", <Code size={14} />, () => void go().toggleCode().run(), on.code)}
          {tool(on.link ? "Remove link" : "Link", <LinkIcon size={14} />, () => void link(), on.link)}
        </div>
      </BubbleMenu>
      <BubbleMenu editor={editor} pluginKey="table" shouldShow={({ editor: e, state }) => e.isEditable && e.isFocused && e.isActive("table") && state.selection.empty} options={{ placement: "bottom-start", offset: 6 }} className="z-[90]">
        <div className={bar} role="toolbar" aria-label="Table">
          {tool("Add row", <>Add row</>, () => void go().addRowAfter().run())}
          {tool("Add column", <>Add column</>, () => void go().addColumnAfter().run())}
          {tool("Delete row", <>Delete row</>, () => void go().deleteRow().run())}
          {tool("Delete column", <>Delete column</>, () => void go().deleteColumn().run())}
          {tool("Delete table", <Trash size={13} />, () => void go().deleteTable().run())}
        </div>
      </BubbleMenu>
    </>
  );
}
