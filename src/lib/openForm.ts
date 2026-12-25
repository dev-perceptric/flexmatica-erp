import type { Form } from "./forms/schema.ts";

/** What a form's page needs: form_open in db/016_forms.sql, without what stays on the server. */
export type OpenForm = {
  name: string;
  kind: "lead" | "client";
  version: number;
  form: Form;
  state: "open" | "paused" | "early" | "closed" | "full" | "answered";
  opens_on: string | null;
  agency: string;
  logo: string | null;
  client: string | null;
  /** What a client answered before, and the files that go with it. */
  answers: Record<string, unknown> | null;
  files: { id: string; name: string }[];
  /** The booking link shown after the form, while it still works. */
  meeting: string | null;
};
export const UPLOADS = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".ppt", ".pptx", ".txt", ".rtf", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic"];
