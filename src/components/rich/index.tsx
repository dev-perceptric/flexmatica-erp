"use client";

import dynamic from "next/dynamic";
import { Loading } from "../ui";

export { RichView } from "./View";
export { keepPicture } from "./Picture";
/** The editor is only fetched where someone writes. */
export const RichEditor = dynamic(() => import("./Editor"), { ssr: false, loading: () => <Loading /> });
