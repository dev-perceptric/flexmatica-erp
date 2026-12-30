"use client";

import { createContext, useContext } from "react";

/** Where a text is, for the files and links in it. Behind a link there's no signed-in app, so it says where to get them. */
export type RichPlace = {
  /** The table its files are in. */
  files: "task_files" | "page_files";
  /** Behind a link: where a file is, and the pages that go with it. */
  open?: { file: (id: string) => string; page: (id: string) => { title: string; href: string } | null };
};
const Ctx = createContext<RichPlace>({ files: "task_files" });
export const RichPlaced = Ctx.Provider;
export const useRichPlace = () => useContext(Ctx);
