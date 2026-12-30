import "server-only";
import type { Doc } from "@/lib/rich";
import { rpc } from "./db";

export type OpenPage = { id: string; title: string; doc: Doc | null; edited: string; agency: string; tree: { id: string; title: string; parent: string | null }[] };
const KEY = /^[0-9a-f]{64}$/, ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** A page behind its link, or one of the pages inside it. */
export const openPage = async (token: string, page?: string): Promise<OpenPage | null> => (KEY.test(token) && (!page || ID.test(page)) ? rpc<OpenPage | null>("page_open", { p_token: token, p_page: page ?? null }) : null);
export type OpenFile = { name: string; data: string; picture: boolean };
/** A picture or a file in such a page. */
export const openFile = async (token: string, page: string, file: string): Promise<OpenFile | null> => (KEY.test(token) && ID.test(page) && ID.test(file) ? rpc<OpenFile | null>("page_file_open", { p_token: token, p_page: page, p_file: file }) : null);
