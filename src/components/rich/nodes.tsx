"use client";

import { Extension, Mark, mergeAttributes, Node } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { refFrom } from "@/lib/rich";
import { RichFile, RichRef, type RefKind } from "./Links";
import { RichPicture } from "./Picture";

// The parts of a text that are ours. The editor knows all of them everywhere, so no text loses something by being opened.

const data = (name: string, key = name) => ({ default: null, parseHTML: (el: HTMLElement) => el.getAttribute(`data-${key}`), renderHTML: (a: Record<string, unknown>) => ({ [`data-${key}`]: a[name] as string }) });

/** A picture, which is one of the files of its task or page. */
export const PictureNode = Node.create({
  name: "picture",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes: () => ({ file: data("file"), alt: { default: "" } }),
  parseHTML: () => [{ tag: "img[data-file]" }],
  renderHTML: ({ HTMLAttributes }) => ["img", mergeAttributes(HTMLAttributes)],
  addNodeView: () => ReactNodeViewRenderer(({ node }: NodeViewProps) => <NodeViewWrapper><RichPicture file={String(node.attrs.file)} alt={String(node.attrs.alt)} /></NodeViewWrapper>),
});

export const FileNode = Node.create({
  name: "file",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes: () => ({ file: data("file"), name: data("name"), size: { ...data("size"), default: 0, parseHTML: (el: HTMLElement) => Number(el.getAttribute("data-size")) || 0 } }),
  parseHTML: () => [{ tag: "div[data-file]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes), String(HTMLAttributes["data-name"] ?? "")],
  addNodeView: () => ReactNodeViewRenderer(({ node }: NodeViewProps) => <NodeViewWrapper><RichFile file={String(node.attrs.file)} name={String(node.attrs.name ?? "File")} size={Number(node.attrs.size) || 0} /></NodeViewWrapper>),
});

export const RefNode = Node.create({
  name: "ref",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ kind: data("kind"), id: data("id", "ref") }),
  parseHTML: () => [{ tag: "span[data-ref]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes)],
  addNodeView: () => ReactNodeViewRenderer(({ node }: NodeViewProps) => <NodeViewWrapper as="span"><RichRef kind={node.attrs.kind as RefKind} id={String(node.attrs.id)} /></NodeViewWrapper>, { as: "span" }),
});

export const TONES = ["gray", "blue", "green", "amber", "red"] as const;
export const CalloutNode = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes: () => ({ tone: { default: "gray", parseHTML: (el) => el.getAttribute("data-callout"), renderHTML: (a) => ({ "data-callout": a.tone as string }) } }),
  parseHTML: () => [{ tag: "div[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes), 0],
  addNodeView: () => ReactNodeViewRenderer(({ node }: NodeViewProps) => <NodeViewWrapper data-callout={node.attrs.tone as string}><NodeViewContent /></NodeViewWrapper>),
});

/** The words a comment is about. Two comments can be about the same words. */
export const CommentMark = Mark.create({
  name: "comment",
  inclusive: false,
  excludes: "",
  addAttributes: () => ({ id: data("id", "comment") }),
  parseHTML: () => [{ tag: "span[data-comment]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes), 0],
});

/** An address of one of our tasks or pages becomes a link that shows its title. */
export const PasteRef = Extension.create({
  name: "pasteRef",
  // Before the one that makes a link of any address.
  priority: 1100,
  addProseMirrorPlugins() {
    const { editor } = this;
    return [new Plugin({ props: { handlePaste: (_, e) => {
      const ref = refFrom(e.clipboardData?.getData("text/plain").trim() ?? "", window.location.origin);
      return !!ref && editor.state.selection.empty && !editor.isActive("codeBlock") && editor.chain().insertContent([{ type: "ref", attrs: ref }, { type: "text", text: " " }]).run();
    } } })];
  },
});
