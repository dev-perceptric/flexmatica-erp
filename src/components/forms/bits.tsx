"use client";

import { AlignLeft, Calendar, Check, CheckSquare, ChevronsUpDown, Globe, Hash, Heading, Mail, PageText, Phone, RadioIcon, Star, TypeIcon, Upload } from "../Icons";
import { Badge, type Tone } from "../ui";
import type { FieldType } from "@/lib/forms/schema";

export const TYPE: Record<FieldType, { label: string; icon: React.ReactNode }> = {
  text: { label: "Short text", icon: <TypeIcon size={14} /> },
  textarea: { label: "Long text", icon: <AlignLeft size={14} /> },
  email: { label: "Email address", icon: <Mail size={14} /> },
  phone: { label: "Phone number", icon: <Phone size={14} /> },
  url: { label: "Website", icon: <Globe size={14} /> },
  number: { label: "Number", icon: <Hash size={14} /> },
  choice: { label: "Single choice", icon: <RadioIcon size={14} /> },
  multi: { label: "Multiple choice", icon: <CheckSquare size={14} /> },
  dropdown: { label: "Dropdown", icon: <ChevronsUpDown size={14} /> },
  checkbox: { label: "Checkbox", icon: <Check size={14} /> },
  date: { label: "Date", icon: <Calendar size={14} /> },
  rating: { label: "Rating", icon: <Star size={14} /> },
  file: { label: "File upload", icon: <Upload size={14} /> },
  heading: { label: "Heading", icon: <Heading size={14} /> },
  paragraph: { label: "Paragraph", icon: <PageText size={14} /> },
};

export type FormKind = "lead" | "client";
export const KIND: Record<FormKind, { label: string; tone: Tone }> = { lead: { label: "Lead form", tone: "sky" }, client: { label: "Client form", tone: "violet" } };

export type Standing = { version: number; changed: boolean; paused: boolean; opens_on: string | null; closes_on: string | null };
/** Where a form stands today, in one word. */
export function stateOf(f: Standing, today: string): { label: string; tone: Tone } {
  if (!f.version) return { label: "Draft", tone: "gray" };
  if (f.paused) return { label: "Paused", tone: "amber" };
  if (f.closes_on && f.closes_on < today) return { label: "Closed", tone: "gray" };
  if (f.opens_on && f.opens_on > today) return { label: "Scheduled", tone: "sky" };
  return f.changed ? { label: "Unpublished changes", tone: "amber" } : { label: "Live", tone: "green" };
}
export const STATES = ["Live", "Unpublished changes", "Draft", "Scheduled", "Paused", "Closed"];
export const STATE_TONES: Record<string, Tone> = { Live: "green", "Unpublished changes": "amber", Draft: "gray", Scheduled: "sky", Paused: "amber", Closed: "gray" };
export const State = ({ f, today }: { f: Standing; today: string }) => { const s = stateOf(f, today); return <Badge tone={s.tone}>{s.label}</Badge>; };

export const formLink = (key: string) => `${window.location.origin}/f/${key}`;
export const requestLink = (token: string) => `${window.location.origin}/r/${token}`;
