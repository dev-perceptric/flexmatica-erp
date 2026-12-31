import type { CSSProperties, ReactNode } from "react";
import { LookStyle } from "./LookStyle";
import { brandFonts, brandVars, type Look } from "@/lib/brand";

/** What's inside wears the agency's brand (the rules are in globals.css). `page` is a whole client page, where menus and
 *  dialogs sit outside this box, so its values go on the page itself. `data-client` is there without a brand too:
 *  it keeps our own look off what a client sees. */
export function Branded({ look, page = false, children }: { look: Look | null; page?: boolean; children: ReactNode }) {
  const client = page ? "page" : "part";
  if (!look) return <div data-client={client} className="contents">{children}</div>;
  const vars = brandVars(look);
  return (
    <>
      {brandFonts(look).map((f) => (
        <link key={f} rel="stylesheet" href={`/font?name=${encodeURIComponent(f)}`} precedence="brand" />
      ))}
      {page ? <style>{`:root{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";")}}`}</style> : null}
      <div data-client={client} data-brand={client} data-wide={look.wide || undefined} data-style={look.style} className="contents" style={page ? undefined : (vars as CSSProperties)}>
        <LookStyle style={look.style}>{children}</LookStyle>
      </div>
    </>
  );
}
