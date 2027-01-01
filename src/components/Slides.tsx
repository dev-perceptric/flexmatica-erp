"use client";

import { useStyle } from "./LookStyle";
import { AgencyMark } from "./QuotePaper";
import { TopicIcon } from "./topicIcon";
import { formatMoney } from "@/lib/books/money";
import type { Style } from "@/lib/brand";
import { amountOf, filledSlides, LAYOUT, newItem, pricesOf, rowsOf, type Item, type Slide } from "@/lib/proposal";
import { rateWords } from "@/lib/rates";
import { BOX, mixedTax, PER, packFacts, packOf, priceWords, roomOf, type Line, type Pack } from "@/lib/quotes";

// A proposal's slides in the agency's brand and one of its three styles: Modern, Bold or Editorial (.sheet in globals.css).
// Wide ones are 16 by 9 and everything scales with the slide; on a phone each slide is a page of normal text instead. A
// slide grows with its words, so nothing is cut off. How each style fills a slide follows Presenton's templates (Apache 2.0).

export type Deck = { agency: string; logo: string | null; client: string; title: string; date: string; lines: Line[]; packages: Pack[]; taxBp: number; currency: string };
export const pictureUrl = (id: string) => `/picture/${id}`;
const PAD = "p-6 @min-[440px]:p-[3.2em]";
const GRID = ["", "@min-[440px]:grid-cols-1", "@min-[440px]:grid-cols-2", "@min-[440px]:grid-cols-3", "@min-[440px]:grid-cols-4"];
/** Columns for so many boxes, with no lonely last one where it can be helped. */
const cols = (n: number, most = 4) => GRID[n <= most ? n : n % 3 === 0 || n === 5 || n > 8 ? 3 : 4] ?? GRID[3]!;

// eslint-disable-next-line @next/next/no-img-element
const Img = ({ id, className }: { id: string; className: string }) => <img src={pictureUrl(id)} alt="" loading="lazy" className={className} />;

/** `ghost` shows what an empty part is for, while it's being written. */
export function SlideView({ s: raw, d, n, of, ghost = false }: { s: Slide; d: Deck; n: number; of: number; ghost?: boolean }) {
  const style = useStyle();
  const [s] = filledSlides([raw], d) as [Slide];
  const spec = LAYOUT[s.layout];
  const rows = rowsOf(s, d.lines);
  const items: Item[] = rows.length || !ghost ? rows : s.layout === "services" ? [newItem({ title: "Quote services" })] : s.items.map((i) => ({ ...i, title: i.title || spec.item?.title || "", text: i.text || spec.item?.text || "", value: i.value || spec.item?.value || "" }));
  const faint = ghost && !rows.length && s.layout !== "pricing" ? "opacity-40" : "";
  const heading = s.heading.trim() || (ghost && s.layout !== "quote" ? spec.label : "");
  const text = s.text.trim() || (ghost && !rows.length && s.layout !== "services" && s.layout !== "pricing" ? (spec.text ?? "") : "");
  const dim = s.text.trim() ? "" : "opacity-40";
  const tone = s.layout === "numbers" && style === "modern" ? "fill" : s.layout === "quote" ? (style === "bold" ? "fill" : style === "modern" ? "soft" : undefined) : undefined;
  const page = (
    <p className="s-tiny flex justify-between gap-4">
      <span className="wrap-anywhere">{d.agency}</span>
      <span className="shrink-0 tabular-nums">{n} / {of}</span>
    </p>
  );
  const head = heading ? <h2 className="s-h">{heading}</h2> : null;
  const intro = text ? <p className={`s-text ${dim}`} style={{ color: "var(--s-muted)" }}>{text}</p> : null;
  // A title over the whole width, or beside what it's about.
  const over = <header className="grid gap-x-[3em] gap-y-2 @min-[440px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] @min-[440px]:items-end">{head ?? <span />}{intro}</header>;
  const beside = (body: React.ReactNode, wide = false) => (
    <div className={`grid flex-1 gap-6 @min-[440px]:gap-[3.4em] ${wide ? "@min-[440px]:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]" : "@min-[440px]:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)]"}`}>
      <div className="flex flex-col gap-3 @min-[440px]:gap-[1.2em]">
        {style === "modern" ? <span aria-hidden className="block h-1 w-10 rounded-full" style={{ background: "var(--s-fill)" }} /> : null}
        {head}
        {intro}
      </div>
      <div className={`flex min-w-0 flex-col ${faint}`}>{body}</div>
    </div>
  );
  const under = (body: React.ReactNode) => (
    <>
      {over}
      <div className={`mt-6 flex flex-1 flex-col @min-[440px]:mt-[2.6em] ${faint}`}>{body}</div>
    </>
  );
  const body = () => {
    switch (s.layout) {
      case "pricing":
        if (d.packages.length) return under(<Packs d={d} style={style} />);
        return style === "bold" ? under(<Prices d={d} style={style} side />) : beside(<Prices d={d} style={style} />, true);
      case "chart":
        return style === "bold" ? under(<Chart items={items} />) : beside(<Chart items={items} />);
      case "numbers":
        return under(<Numbers items={items} style={style} />);
      case "team":
        return under(<Team items={items} style={style} />);
      case "timeline":
        return style === "editorial" ? beside(<Ruled items={items} lead={(i) => i.value} />) : under(<Path items={items} />);
      case "steps":
        return style === "editorial" ? beside(<Ruled items={items} lead={(_, k) => `${k + 1}`} />) : under(<Panels items={items} lead={(_, k) => <Numeral n={k + 1} style={style} />} />);
      default:
        return style === "editorial" ? beside(<Ruled items={items} lead={(_, k) => `${k + 1}`} />) : style === "bold" ? under(<Panels items={items} lead={(i) => <Chip of={i.title} />} />) : beside(<List items={items} />);
    }
  };
  return (
    <div className="@container w-full">
      <article aria-label={heading || spec.label} data-style={style} data-tone={tone} className="sheet slide relative flex w-full flex-col overflow-clip rounded-2xl shadow-card @min-[440px]:aspect-video">
        {s.layout === "cover" ? (
          <Cover s={s} d={d} style={style} text={text} dim={dim} />
        ) : s.layout === "text" && style === "modern" ? (
          <WordsPanel head={head} text={text} dim={dim} page={page} />
        ) : s.layout === "picture" ? (
          <div className="grid flex-1 @min-[440px]:grid-cols-2">
            <div className={`flex flex-col ${PAD}`}>
              <div className="my-auto flex flex-col gap-3 @min-[440px]:gap-[1.2em]">{head}{intro}</div>
              <footer className="mt-6 @min-[440px]:mt-0">{page}</footer>
            </div>
            <div className={`relative -order-1 min-h-52 @min-[440px]:order-none ${style === "bold" ? "" : "m-4 mb-0 @min-[440px]:m-[1.6em] @min-[440px]:ml-0"}`}>
              <div className="absolute inset-0 overflow-hidden" style={{ background: "var(--s-card)", borderRadius: style === "bold" ? 0 : "var(--s-round)", boxShadow: s.image ? undefined : "inset 0 0 0 1px var(--s-line)" }}>
                {s.image ? <Img id={s.image} className="size-full object-cover" /> : null}
              </div>
            </div>
          </div>
        ) : s.layout === "quote" ? (
          <div className={`flex flex-1 flex-col ${PAD}`}>
            <div className={`my-auto grid items-center gap-6 @min-[440px]:gap-[3em] ${s.image ? "@min-[440px]:grid-cols-[minmax(0,1fr)_auto]" : style === "editorial" ? "mx-auto max-w-[36em] text-center" : ""}`}>
              <div>
                <svg aria-hidden viewBox="0 0 40 28" className={`h-6 @min-[440px]:h-[2em] ${style === "editorial" && !s.image ? "mx-auto" : ""}`} style={{ fill: "var(--s-mark)" }}>
                  <path d="M0 28V16C0 7 5 1 15 0v6c-5 1-7 4-7 8h7v14zm22 0V16C22 7 27 1 37 0v6c-5 1-7 4-7 8h7v14z" />
                </svg>
                <blockquote className={`s-quote mt-4 @min-[440px]:mt-[.8em] ${dim}`}>{text || spec.text}</blockquote>
                {items[0] ? (
                  <p className={`mt-5 ${faint}`}>
                    <span className="s-title">{items[0].title}</span>
                    {items[0].text ? <span className="s-small block">{items[0].text}</span> : null}
                  </p>
                ) : null}
              </div>
              {s.image ? <Img id={s.image} className={`size-24 object-cover @min-[440px]:size-[13em] ${style === "editorial" ? "" : "rounded-full"}`} /> : null}
            </div>
            {page}
          </div>
        ) : (
          <div className={`flex flex-1 flex-col ${PAD}`}>
            {style === "editorial" ? <div className="mb-5 border-b pb-3 @min-[440px]:mb-[2em] @min-[440px]:pb-[.9em]" style={{ borderColor: "var(--s-line)" }}>{page}</div> : null}
            {s.layout === "text" ? <Words head={head} text={text} dim={dim} style={style} /> : body()}
            {style === "editorial" ? null : <footer className="mt-6 @min-[440px]:mt-0 @min-[440px]:pt-[1.6em]">{page}</footer>}
          </div>
        )}
      </article>
    </div>
  );
}

/** A heading with a paragraph as large as a slide allows. */
function Words({ head, text, dim, style }: { head: React.ReactNode; text: string; dim: string; style: Style }) {
  const long = text.length > 420;
  if (style === "bold")
    return (
      <div className="grid flex-1 gap-4 @min-[440px]:content-between @min-[440px]:gap-[2em]">
        <div>{head}</div>
        {text ? <p className={`s-text ${dim} @min-[440px]:max-w-[82%] ${long ? "" : "@min-[440px]:text-[1.7em] @min-[440px]:leading-[1.45]"}`}>{text}</p> : null}
      </div>
    );
  return (
    <div className="grid flex-1 gap-4 @min-[440px]:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] @min-[440px]:gap-[3.4em]">
      <div>{head}</div>
      {text ? <p className={`s-text ${dim} ${long ? "" : style === "editorial" ? "@min-[440px]:[font-family:var(--s-head)] @min-[440px]:text-[2em] @min-[440px]:leading-[1.32]" : "@min-[440px]:text-[1.42em] @min-[440px]:leading-[1.5]"}`}>{text}</p> : null}
    </div>
  );
}
/** The same in the Modern style: the heading on a panel in the brand's color. */
function WordsPanel({ head, text, dim, page }: { head: React.ReactNode; text: string; dim: string; page: React.ReactNode }) {
  const long = text.length > 420;
  return (
    <div className="grid flex-1 @min-[440px]:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
      <div className="relative m-4 mb-0 flex min-h-24 items-end overflow-hidden p-5 @min-[440px]:m-[1.6em] @min-[440px]:mr-0 @min-[440px]:p-[1.8em]" style={{ background: "var(--s-fill)", color: "var(--s-on)", borderRadius: "calc(var(--s-round) + 4px)" }}>
        <Rings flip />
        <div className="relative">{head}</div>
      </div>
      <div className={`flex flex-col ${PAD}`}>
        <p className={`s-text my-auto ${dim} ${long ? "" : "@min-[440px]:text-[1.42em] @min-[440px]:leading-[1.55]"}`}>{text}</p>
        <footer className="mt-6 @min-[440px]:mt-0 @min-[440px]:pt-[1.6em]">{page}</footer>
      </div>
    </div>
  );
}

function Cover({ s, d, style, text, dim }: { s: Slide; d: Deck; style: Style; text: string; dim: string }) {
  const words = s.heading.trim() || d.title.trim() || "Proposal";
  // Beside the picture a long title would fill the whole height, so it's set smaller there.
  const title = <h1 className={`s-cover ${style === "modern" && words.length > 24 ? "s-long" : ""}`}>{words}</h1>;
  const sub = text ? <p className={`s-text max-w-[40em] @min-[440px]:text-[1.15em] ${dim}`} style={{ color: "var(--s-muted)" }}>{text}</p> : null;
  const facts = (
    <dl className={`grid grid-cols-2 gap-x-6 gap-y-3 @min-[440px]:flex @min-[440px]:gap-x-[3em] ${style === "editorial" ? "@min-[440px]:justify-between" : ""}`}>
      {[["Client", d.client], ["Agency", d.agency], ["Date", d.date]].map(([k, v]) => (
        <div key={k} className="min-w-0 @min-[440px]:min-w-min">
          <dt className="s-tiny">{k}</dt>
          <dd className="s-title wrap-break-word!">{v}</dd>
        </div>
      ))}
    </dl>
  );
  if (style === "bold")
    return (
      <div className={`relative flex min-h-[420px] flex-1 flex-col justify-between gap-8 @min-[440px]:min-h-0 ${PAD}`}>
        {s.image ? (
          <div aria-hidden className="absolute inset-y-0 right-0 w-full @min-[440px]:w-[58%]">
            <Img id={s.image} className="size-full object-cover" />
            <span className="absolute inset-0 bg-[linear-gradient(0deg,var(--s-bg)_12%,transparent_140%)] @min-[440px]:bg-[linear-gradient(90deg,var(--s-bg),transparent_90%)]" />
          </div>
        ) : null}
        <div className="relative"><AgencyMark name={d.agency} logo={d.logo} dark /></div>
        <div className={`relative flex flex-col gap-4 @min-[440px]:gap-[1.3em] ${s.image ? "@min-[440px]:max-w-[60%]" : "@min-[440px]:max-w-[85%]"}`}>{title}{sub}</div>
        <div className="relative border-t pt-4 @min-[440px]:pt-[1.2em]" style={{ borderColor: "var(--s-line)" }}>{facts}</div>
      </div>
    );
  if (style === "editorial")
    return (
      <div className={`flex flex-1 flex-col gap-8 @min-[440px]:gap-[2em] ${PAD}`}>
        <div className="flex justify-between border-b pb-4 @min-[440px]:pb-[1.2em]" style={{ borderColor: "var(--s-line)" }}><AgencyMark name={d.agency} logo={d.logo} /></div>
        <div className={`grid flex-1 items-center gap-6 @min-[440px]:gap-[3em] ${s.image ? "@min-[440px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" : ""}`}>
          <div className="flex flex-col gap-4 @min-[440px]:gap-[1.4em]">{title}{sub}</div>
          {s.image ? <div className="relative -order-1 min-h-52 self-stretch @min-[440px]:order-none @min-[440px]:min-h-0"><Img id={s.image} className="absolute inset-0 size-full object-cover" /></div> : null}
        </div>
        <div className="border-t pt-4 @min-[440px]:pt-[1.2em]" style={{ borderColor: "var(--s-line)" }}>{facts}</div>
      </div>
    );
  return (
    <div className="grid flex-1 @min-[440px]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className={`flex flex-col ${PAD}`}>
        <AgencyMark name={d.agency} logo={d.logo} />
        <div className="my-8 flex flex-col gap-3 @min-[440px]:my-auto @min-[440px]:gap-[1.1em] @min-[440px]:py-[1.6em]">{title}{sub}</div>
        {facts}
      </div>
      <div className="relative -order-1 m-4 mb-0 min-h-40 overflow-hidden @min-[440px]:order-none @min-[440px]:m-[1.6em] @min-[440px]:ml-0" style={{ background: "var(--s-fill)", borderRadius: "calc(var(--s-round) + 4px)" }}>
        {s.image ? <Img id={s.image} className="absolute inset-0 size-full object-cover" /> : <Rings />}
      </div>
    </div>
  );
}

const Chip = ({ of }: { of: string }) => (
  <span aria-hidden className="flex size-9 shrink-0 items-center justify-center [&_svg]:size-[46%] @min-[440px]:size-[2.5em]" style={{ background: "var(--s-fill)", color: "var(--s-on)", borderRadius: "min(var(--s-round), 1em)" }}>
    <TopicIcon of={of} />
  </span>
);
const Numeral = ({ n, style }: { n: number; style: Style }) =>
  style === "bold" ? (
    <span className="s-num !text-[2.6em]" style={{ color: "var(--s-mark)" }}>{String(n).padStart(2, "0")}</span>
  ) : (
    <span className="s-title flex size-9 items-center justify-center tabular-nums @min-[440px]:size-[2.4em]" style={{ background: "var(--s-fill)", color: "var(--s-on)", borderRadius: "min(var(--s-round), 1em)" }}>{n}</span>
  );

/** Rows with an icon each, as tall as the slide together. */
function List({ items }: { items: Item[] }) {
  const two = items.length > 5;
  return (
    <ul className={`grid flex-1 gap-2 @min-[440px]:auto-rows-fr @min-[440px]:gap-[.75em] ${two ? "@min-[440px]:grid-cols-2" : ""}`}>
      {items.map((i, k) => (
        <li key={k} className="flex items-center gap-4 p-4 @min-[440px]:gap-[1.1em] @min-[440px]:px-[1.3em] @min-[440px]:py-[.8em]" style={{ background: "var(--s-card)", borderRadius: "var(--s-round)" }}>
          <Chip of={i.title} />
          <div className="min-w-0 flex-1">
            <h3 className="s-title">{i.title}</h3>
            {i.text ? <p className="s-small mt-[.2em]">{i.text}</p> : null}
          </div>
          {i.value ? <span className="s-small shrink-0 font-medium">{i.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Tall boxes side by side. */
function Panels({ items, lead }: { items: Item[]; lead: (i: Item, k: number) => React.ReactNode }) {
  return (
    <ol className={`grid flex-1 gap-2.5 @min-[440px]:auto-rows-fr @min-[440px]:gap-[.9em] ${cols(items.length)}`}>
      {items.map((i, k) => (
        <li key={k} className="flex items-start gap-4 p-4 @min-[440px]:flex-col @min-[440px]:items-stretch @min-[440px]:justify-between @min-[440px]:gap-[1.4em] @min-[440px]:p-[1.5em]" style={{ background: "var(--s-card)", borderRadius: "var(--s-round)" }}>
          <div className="flex shrink-0 items-start justify-between gap-2">{lead(i, k)}{i.value ? <span className="s-small font-medium">{i.value}</span> : null}</div>
          <div>
            <h3 className="s-title">{i.title}</h3>
            {i.text ? <p className="s-small mt-[.35em]">{i.text}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Lines of a table: a number or a period, a title and its words. */
function Ruled({ items, lead }: { items: Item[]; lead: (i: Item, k: number) => string }) {
  const wide = items.some((i, k) => lead(i, k).length > 3);
  return (
    <ol className="flex flex-1 flex-col">
      {items.map((i, k) => (
        <li key={k} className={`grid flex-1 grid-cols-[2em_minmax(0,1fr)] content-center items-baseline gap-x-4 gap-y-1 border-t py-3 first:border-t-0 @min-[440px]:gap-x-[1.4em] @min-[440px]:py-[.9em] ${wide ? "!grid-cols-1 @min-[440px]:!grid-cols-[8em_minmax(0,1fr)_minmax(0,1.3fr)]" : "@min-[440px]:grid-cols-[2em_minmax(0,1fr)_minmax(0,1.3fr)]"}`} style={{ borderColor: "var(--s-line)" }}>
          <span className={wide ? "s-small !text-[var(--s-mark)] font-medium" : "s-h !text-[1.7em] !leading-none"} style={{ color: "var(--s-mark)" }}>{lead(i, k)}</span>
          <h3 className="s-title">{i.title}</h3>
          <p className={`s-small ${wide ? "" : "col-start-2 @min-[440px]:col-start-3"}`}>{[wide || !i.value ? "" : i.value, i.text].filter(Boolean).join(". ")}</p>
        </li>
      ))}
    </ol>
  );
}

/** Milestones on one line, or down the side on a phone. */
function Path({ items }: { items: Item[] }) {
  const n = items.length;
  return (
    <ol className={`grid flex-1 gap-5 @min-[440px]:items-center @min-[440px]:gap-0 ${["", "", "@min-[440px]:grid-cols-2", "@min-[440px]:grid-cols-3", "@min-[440px]:grid-cols-4", "@min-[440px]:grid-cols-5", "@min-[440px]:grid-cols-6"][n] ?? ""}`}>
      {items.map((i, k) => (
        <li key={k} className="relative h-full pl-9 @min-[440px]:grid @min-[440px]:grid-rows-[1fr_auto_1fr] @min-[440px]:pl-0">
          <p className="s-title @min-[440px]:self-end @min-[440px]:pr-[1em]" style={{ color: "var(--s-mark)" }}>{i.value}</p>
          <span aria-hidden className={`absolute top-1 ${k === n - 1 ? "bottom-1" : "bottom-[-18px]"} left-[7px] w-0.5 @min-[440px]:relative @min-[440px]:inset-auto @min-[440px]:my-[1.3em] @min-[440px]:block @min-[440px]:h-[.2em] @min-[440px]:w-full`} style={{ background: "var(--s-line)" }}>
            <span className="absolute -left-[7px] size-4 rounded-full @min-[440px]:-top-[.5em] @min-[440px]:left-0 @min-[440px]:size-[1.2em]" style={{ background: "var(--s-fill)", boxShadow: "0 0 0 .28em var(--s-bg)" }} />
          </span>
          <div className="@min-[440px]:pr-[1.6em]">
            <h3 className="s-title">{i.title}</h3>
            {i.text ? <p className="s-small mt-[.25em]">{i.text}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Numbers({ items, style }: { items: Item[]; style: Style }) {
  const n = items.length;
  // On one line in its box: the longest number sets the size of all of them.
  const most = Math.max(...items.map((i) => i.value.length), 1);
  const size = Math.max(1.6, Math.min(style === "editorial" ? 5.2 : style === "bold" ? 4.6 : 4, (50 / Math.min(n, 4) - 4.2) / (most * (style === "editorial" ? 0.5 : 0.7))));
  return (
    <dl className={`grid flex-1 gap-3 @min-[440px]:gap-[.9em] ${GRID[Math.min(n, 4)] ?? ""}`}>
      {items.map((i, k) => (
        <div key={k} className={`flex flex-col-reverse justify-between gap-4 p-4 @min-[440px]:gap-[1em] @min-[440px]:p-[1.6em] ${style === "editorial" ? "border-t @min-[440px]:border-t-0 @min-[440px]:border-l" : ""}`} style={{ background: "var(--s-card)", borderRadius: "var(--s-round)", borderColor: "var(--s-line)" }}>
          <dt className="s-text" style={{ color: "var(--s-muted)" }}>{i.title}</dt>
          <dd className="s-num @min-[440px]:!text-[length:var(--n)]" style={{ color: "var(--s-mark)", "--n": `${size}em` } as React.CSSProperties}>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Team({ items, style }: { items: Item[]; style: Style }) {
  const n = items.length;
  return (
    <ul className={`grid flex-1 grid-cols-2 content-center gap-4 @min-[440px]:gap-[1.6em] ${n > 4 ? "@min-[440px]:grid-cols-3" : (GRID[Math.max(n, 3)] ?? "")}`}>
      {items.map((i, k) => (
        <li key={k} className={n > 4 ? "@min-[440px]:flex @min-[440px]:items-center @min-[440px]:gap-[1em]" : ""}>
          <div className={`overflow-hidden ${n > 4 ? "aspect-square @min-[440px]:w-[5.5em] @min-[440px]:shrink-0" : `aspect-square ${style === "editorial" ? "@min-[440px]:aspect-[1/.8]" : "@min-[440px]:aspect-[1/.9]"}`}`} style={{ background: style === "editorial" ? "color-mix(in srgb, var(--s-fill) 9%, var(--s-bg))" : "var(--s-card)", borderRadius: style === "editorial" ? 0 : "var(--s-round)" }}>
            {i.image ? <Img id={i.image} className="size-full object-cover" /> : (
              <span aria-hidden className="s-h flex size-full items-center justify-center" style={{ color: "var(--s-mark)" }}>
                {i.title.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
              </span>
            )}
          </div>
          <div className={n > 4 ? "mt-2 @min-[440px]:mt-0" : "mt-2 @min-[440px]:mt-[.8em]"}>
            <h3 className="s-title">{i.title}</h3>
            {i.text ? <p className="s-small">{i.text}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The numbers they typed as columns, the last one in the brand's color. */
function Chart({ items }: { items: Item[] }) {
  const all = items.map((i) => Math.max(0, amountOf(i.value) ?? 0));
  const most = Math.max(...all, 0) || 1;
  return (
    <ul className="flex min-h-52 flex-1 items-stretch gap-2 @min-[440px]:min-h-0 @min-[440px]:gap-[1em]">
      {items.map((i, k) => (
        <li key={k} className="flex min-w-0 flex-1 flex-col text-center">
          <div className="flex min-h-40 flex-1 flex-col justify-end @min-[440px]:min-h-0">
            <p className="s-title mb-[.4em] tabular-nums wrap-anywhere">{i.value}</p>
            <div aria-hidden className="w-full" style={{ height: `${Math.max(1.5, (all[k]! / most) * 82)}%`, background: k === items.length - 1 ? "var(--s-fill)" : "color-mix(in srgb, var(--s-fill) var(--s-tint), var(--s-bg))", borderRadius: "min(var(--s-round), .7em) min(var(--s-round), .7em) 0 0" }} />
          </div>
          <p className="s-small border-t pt-[.6em]" style={{ borderColor: "var(--s-line)" }}>{i.title}</p>
        </li>
      ))}
    </ul>
  );
}

/** The packages side by side, with a line around the one that's picked. */
function Packs({ d, style }: { d: Deck; style: Style }) {
  const money = (n: number) => formatMoney(n, d.currency);
  const picked = packOf(d.lines, d.packages);
  return (
    <ul className={`grid flex-1 gap-3 @min-[440px]:grid-rows-[auto_auto_auto_1fr_auto] @min-[440px]:gap-[1em] ${GRID[d.packages.length]}`}>
      {d.packages.map((k, i) => {
        const { totals: [first, ...rest], room, saves, items } = packFacts(d.lines, k.id);
        return (
          <li key={k.id} className={`row-span-5 grid min-w-0 grid-rows-subgrid gap-y-0 ${style === "editorial" ? "border-t-2 pt-[1em]" : "p-4 @min-[440px]:p-[1.3em]"}`} style={{ borderColor: k === picked ? "var(--s-mark)" : "var(--s-line)", ...(style === "editorial" ? {} : { background: "var(--s-card)", borderRadius: "var(--s-round)", boxShadow: k === picked ? "inset 0 0 0 2px var(--s-mark)" : undefined }) }}>
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="s-title wrap-anywhere">{k.name.trim() || `Package ${i + 1}`}</span>
              {k.best ? <span className="s-tiny" style={{ color: "var(--s-mark)" }}>Recommended</span> : null}
            </p>
            <p className={k.text.trim() ? "s-small mt-[.4em] wrap-anywhere" : ""}>{k.text.trim()}</p>
            <p className="mt-[.8em] tabular-nums">
              <span className="s-h !text-[1.6em]" style={{ color: "var(--s-mark)" }}>{money(first?.total ?? 0)}</span> <span className="s-small">{room ? "minimum per month" : PER[first?.every ?? "once"]}</span>
              {room ? <span className="s-small block">Up to {money(first!.total + room)} per month</span> : null}
              {rest.map((t) => <span key={t.every} className="s-small block">{money(t.total)} {PER[t.every]}</span>)}
              {saves ? <span className="s-small block" style={{ color: "var(--s-mark)" }}>Saves {money(saves)} per year</span> : null}
            </p>
            <ul className="mt-[.8em]">
              {items.map((t, n) => (
                <li key={n} className="border-t py-[.45em] wrap-anywhere" style={{ borderColor: "var(--s-line)" }}>{t}</li>
              ))}
            </ul>
            <p className={d.taxBp ? "s-small border-t pt-[.5em]" : ""} style={{ borderColor: "var(--s-line)" }}>{d.taxBp ? `Plus ${d.taxBp / 100}% tax` : ""}</p>
          </li>
        );
      })}
    </ul>
  );
}

/** The quote's own services and totals. */
function Prices({ d, style, side = false }: { d: Deck; style: Style; side?: boolean }) {
  const all = pricesOf(d.lines, d.taxBp);
  const money = (n: number) => formatMoney(n, d.currency);
  const plain = style === "editorial";
  return (
    <div className={`grid flex-1 gap-3 @min-[440px]:gap-[1em] ${side && all.length > 1 ? "@min-[440px]:grid-cols-2" : ""}`}>
      {all.map((g) => (
        <section key={g.every} aria-label={BOX[g.every].title} className={`flex flex-col ${plain ? "" : "p-4 @min-[440px]:px-[1.4em] @min-[440px]:py-[1.05em]"}`} style={{ background: "var(--s-card)", borderRadius: "var(--s-round)" }}>
          <h3 className="s-small font-medium">{BOX[g.every].title}</h3>
          <ul className="mt-[.4em] flex-1">
            {g.lines.map((l) => (
              <li key={l.id} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t py-[.48em] first:border-t-0" style={{ borderColor: "var(--s-line)" }}>
                <span className="s-title min-w-0">
                  {l.name.trim()}
                  {l.rate ? <span className="s-small block font-normal">{rateWords({ price: l.price, rate: l.rate }, d.currency)}</span> : null}
                </span>
                <span className="ml-auto tabular-nums" style={{ color: l.optional && !l.picked ? "var(--s-muted)" : undefined }}>{l.optional && !l.picked ? (l.price || l.rate ? "Optional, +" : "Optional, ") : ""}{l.rate ? "From " : ""}{priceWords(l, money)}</span>
              </li>
            ))}
          </ul>
          {g.tax ? <p className="s-small flex justify-between gap-4 border-t py-[.6em] tabular-nums" style={{ borderColor: "var(--s-line)" }}><span>Tax{mixedTax(g.lines, d.taxBp) ? "" : ` ${(g.lines[0]?.tax_bp ?? d.taxBp) / 100}%`}</span><span>{money(g.tax)}</span></p> : null}
          <p className="flex flex-wrap items-baseline justify-between gap-x-4 border-t-2 pt-[.6em]" style={{ borderColor: "var(--s-mark)" }}>
            <span className="s-title">{g.every === "month" && roomOf(g.lines, d.taxBp) ? "Monthly minimum" : BOX[g.every].total}</span>
            <span className="s-h ml-auto !text-[1.6em] tabular-nums" style={{ color: "var(--s-mark)" }}>{money(g.total)}</span>
          </p>
        </section>
      ))}
    </div>
  );
}

/** The cover's own drawing when it has no picture: rings in the brand's color. */
const Rings = ({ flip = false }) => (
  <svg aria-hidden viewBox="0 0 400 540" preserveAspectRatio="xMaxYMax slice" className={`absolute inset-0 size-full ${flip ? "-scale-y-100" : ""}`} fill="none" strokeWidth={26} style={{ stroke: "var(--s-on)" }}>
    {[70, 140, 210, 280, 350].map((r, i) => (
      <circle key={r} cx={400} cy={540} r={r} strokeOpacity={(0.3 - i * 0.05) * (flip ? 0.5 : 1)} />
    ))}
    {flip ? null : <circle cx={400} cy={540} r={36} stroke="none" style={{ fill: "var(--b-accent, #ffffff)" }} />}
  </svg>
);
