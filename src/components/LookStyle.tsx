"use client";

import { createContext, useContext } from "react";
import type { Style } from "@/lib/brand";

const Ctx = createContext<Style>("modern");
/** The style of the brand a page is drawn in (components/Branded.tsx). */
export const useStyle = () => useContext(Ctx);
export const LookStyle = ({ style, children }: { style: Style; children: React.ReactNode }) => <Ctx value={style}>{children}</Ctx>;
