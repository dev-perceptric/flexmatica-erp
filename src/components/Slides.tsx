"use client";

import { AgencyMark } from "./QuotePaper";
import { LAYOUT, rowsOf, type Item, type Slide } from "@/lib/proposal";
import type { Line } from "@/lib/quotes";

// A proposal's slides in the agency's brand. Wide ones are 16 by 9 and everything scales with the slide; on a phone each
// slide is a page of normal text instead. A slide grows with its words, so nothing is cut off.

export type Deck = { agency: string; logo: string | null; client: string; title: string; date: string; lines: Line[] };
const [MAIN, ON, SOFT, WORDS] = ["var(--b-primary, #333333)", "var(--b-on, #ffffff)", "var(--b-soft, #f4f4f4)", "var(--b-text, #333333)"];
const HEAD = "brand-head !text-inherit text-[24px] leading-[1.12] font-semibold tracking-[-0.02em] text-balance wrap-anywhere @min-[440px]:text-[clamp(22px,4.3cqw,44px)]";
const BODY = "text-[14px] leading-relaxed whitespace-pre-wrap wrap-anywhere @min-[440px]:text-[clamp(11px,1.75cqw,17px)]";
const SMALL = "text-[13px] leading-snug whitespace-pre-wrap wrap-anywhere @min-[440px]:text-[clamp(10px,1.5cqw,14.5px)]";
const TITLE = "text-[15px] leading-snug font-semibold wrap-anywhere @min-[440px]:text-[clamp(12px,1.9cqw,18px)]";
const PAD = "p-6 @min-[440px]:p-[5.4cqw]";
const COLS = ["", "@min-[440px]:grid-cols-1", "@min-[440px]:grid-cols-2", "@min-[440px]:grid-cols-3", "@min-[440px]:grid-cols-4", "@min-[440px]:grid-cols-5", "@min-[440px]:grid-cols-6"];
const cols = (n: number, most: number) => COLS[n <= most ? n : n === 4 ? 2 : 3]!;
export const pictureUrl = (id: string) => `/picture/${id}`;

// eslint-disable-next-line @next/next/no-img-element
const Img = ({ id, className }: { id: string; className: string }) => <img src={pictureUrl(id)} alt="" loading="lazy" className={className} />;

/** `ghost` shows what an empty part is for, while it's being written. */
export function SlideView({ s, d, n, of, ghost = false }: { s: Slide; d: Deck; n: number; of: number; ghost?: boolean }) {
  const rows = rowsOf(s, d.lines);
  const spec = LAYOUT[s.layout];
  const items: Item[] = rows.length || !ghost ? rows : s.layout === "services" ? [{ title: "Quote services", text: "", value: "", image: "" }] : (s.items.length ? s.items : []).map((i) => ({ ...i, title: i.title || spec.item?.title || "", text: i.text || spec.item?.text || "", value: i.value || spec.item?.value || "" }));
  const faint = ghost && !rows.length ? "opacity-40" : "";
  const heading = s.heading.trim() || (ghost && s.layout !== "quote" ? spec.label : "");
  const text = s.text.trim() || (ghost && !rows.length && s.layout !== "services" ? (spec.text ?? "") : "");
  const top = (
    <header className="grid gap-x-[4cqw] gap-y-2 @min-[440px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] @min-[440px]:items-end">
      {heading ? <h2 className={HEAD}>{heading}</h2> : <span />}
      {text ? <p className={`${BODY} ${s.text.trim() ? "" : "opacity-40"}`}>{text}</p> : null}
    </header>
  );
  const foot = (light = false) => (
    <footer className={`mt-6 flex justify-between gap-4 text-[11px] @min-[440px]:mt-0 @min-[440px]:pt-[2cqw] @min-[440px]:text-[clamp(9px,1.15cqw,12px)] ${light ? "opacity-70" : "text-muted"}`}>
      <span className="wrap-anywhere">{d.agency}</span>
      <span className="shrink-0 tabular-nums">
        {n} / {of}
      </span>
    </footer>
  );
  return (
    <div className="@container w-full">
      <article aria-label={heading || spec.label} className="relative flex w-full flex-col overflow-clip rounded-2xl bg-panel text-ink shadow-card @min-[440px]:aspect-video" style={s.layout === "numbers" ? { background: MAIN, color: ON } : s.layout === "quote" ? { background: SOFT } : undefined}>
        {s.layout === "cover" ? (
          <div className="grid flex-1 @min-[440px]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <div className={`flex flex-col ${PAD}`}>
              <AgencyMark name={d.agency} logo={d.logo} />
              <div className="my-8 @min-[440px]:my-auto">
                <h1 className="brand-head text-[30px] leading-[1.06] font-semibold tracking-[-0.025em] text-balance wrap-anywhere @min-[440px]:text-[clamp(26px,5.6cqw,58px)]">{s.heading.trim() || d.title.trim() || "Proposal"}</h1>
                {text ? <p className={`mt-3 max-w-[44ch] ${BODY} ${s.text.trim() ? "text-body" : "opacity-40"}`}>{text}</p> : null}
              </div>
              <p className={`${SMALL} text-muted`}>
                Prepared for <span className="font-semibold text-ink">{d.client}</span>
                <br />
                {d.date}
              </p>
            </div>
            <div className="relative -order-1 min-h-32 overflow-hidden @min-[440px]:order-none" style={{ background: MAIN }}>
              {s.image ? <Img id={s.image} className="absolute inset-0 size-full object-cover" /> : <Rings />}
            </div>
          </div>
        ) : s.layout === "picture" ? (
          <div className="grid flex-1 @min-[440px]:grid-cols-2">
            <div className={`flex flex-col ${PAD}`}>
              <div className="my-auto">
                {heading ? <h2 className={HEAD}>{heading}</h2> : null}
                {text ? <p className={`mt-4 ${BODY} ${s.text.trim() ? "text-body" : "opacity-40"}`}>{text}</p> : null}
              </div>
              {foot()}
            </div>
            <div className="relative -order-1 min-h-48 overflow-hidden @min-[440px]:order-none" style={{ background: SOFT }}>
              {s.image ? <Img id={s.image} className="absolute inset-0 size-full object-cover" /> : null}
            </div>
          </div>
        ) : s.layout === "quote" ? (
          <div className={`flex flex-1 flex-col ${PAD}`}>
            <div className="my-auto grid items-center gap-6 @min-[440px]:grid-cols-[minmax(0,1fr)_auto] @min-[440px]:gap-[5cqw]">
              <div>
                <svg aria-hidden viewBox="0 0 40 28" className="h-6 @min-[440px]:h-[3.6cqw]" style={{ fill: MAIN }}>
                  <path d="M0 28V16C0 7 5 1 15 0v6c-5 1-7 4-7 8h7v14zm22 0V16C22 7 27 1 37 0v6c-5 1-7 4-7 8h7v14z" />
                </svg>
                <blockquote className={`brand-head mt-4 text-[19px] leading-[1.35] font-medium text-pretty whitespace-pre-wrap wrap-anywhere @min-[440px]:text-[clamp(15px,2.9cqw,30px)] ${s.text.trim() ? "" : "opacity-40"}`}>{text || spec.text}</blockquote>
                {items[0] ? (
                  <p className={`mt-5 ${SMALL} ${faint}`}>
                    <span className="font-semibold">{items[0].title}</span>
                    {items[0].text ? <span className="block text-muted">{items[0].text}</span> : null}
                  </p>
                ) : null}
              </div>
              {s.image ? <Img id={s.image} className="size-24 rounded-full object-cover @min-[440px]:size-[20cqw]" /> : null}
            </div>
            {foot()}
          </div>
        ) : s.layout === "text" ? (
          <div className={`flex flex-1 flex-col ${PAD}`}>
            <div className="grid gap-4 @min-[440px]:my-auto @min-[440px]:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] @min-[440px]:gap-[5cqw]">
              <div>
                <span aria-hidden className="mb-4 block h-1 w-10 rounded-full" style={{ background: MAIN }} />
                {heading ? <h2 className={HEAD}>{heading}</h2> : null}
              </div>
              {text ? <p className={`${BODY} ${s.text.trim() ? "text-body" : "opacity-40"}`}>{text}</p> : null}
            </div>
            {foot()}
          </div>
        ) : (
          <div className={`flex flex-1 flex-col ${PAD}`}>
            {top}
            <div className={`my-6 @min-[440px]:my-auto @min-[440px]:py-[3cqw] ${faint}`}>
              <Rows s={s} items={items} />
            </div>
            {foot(s.layout === "numbers")}
          </div>
        )}
      </article>
    </div>
  );
}

function Rows({ s, items }: { s: Slide; items: Item[] }) {
  const n = items.length;
  if (s.layout === "numbers")
    return (
      <dl className={`grid gap-6 @min-[440px]:gap-[3cqw] ${cols(n, 4)}`}>
        {items.map((i, k) => (
          <div key={k} className="flex flex-col-reverse justify-end border-t border-current/25 pt-3">
            <dt className={`${SMALL} mt-1 opacity-85`}>{i.title}</dt>
            <dd className={`brand-head leading-none font-semibold tracking-[-0.03em] wrap-anywhere tabular-nums ${n > 3 ? "text-[36px] @min-[440px]:text-[clamp(22px,5cqw,52px)]" : "text-[40px] @min-[440px]:text-[clamp(26px,6.6cqw,68px)]"}`}>{i.value}</dd>
          </div>
        ))}
      </dl>
    );
  if (s.layout === "steps" || s.layout === "timeline")
    return (
      <ol className={`grid gap-5 @min-[440px]:gap-0 ${COLS[n]}`}>
        {items.map((i, k) => (
          <li key={k} className="relative pl-11 @min-[440px]:pr-[2cqw] @min-[440px]:pl-0">
            {k < n - 1 ? <span aria-hidden className="absolute top-9 bottom-[-16px] left-[15px] w-px bg-line-strong @min-[440px]:top-[1.6cqw] @min-[440px]:right-0 @min-[440px]:bottom-auto @min-[440px]:left-[3.2cqw] @min-[440px]:h-px @min-[440px]:w-auto" /> : null}
            {s.layout === "steps" ? (
              <span className="absolute top-0 left-0 flex size-8 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums @min-[440px]:relative @min-[440px]:size-[3.2cqw] @min-[440px]:text-[clamp(9px,1.5cqw,15px)]" style={{ background: MAIN, color: ON }}>
                {k + 1}
              </span>
            ) : (
              <span className="absolute top-1.5 left-2 size-4 rounded-full border-[4px] bg-panel @min-[440px]:relative @min-[440px]:top-0 @min-[440px]:left-0 @min-[440px]:my-[.7cqw] @min-[440px]:block @min-[440px]:size-[1.8cqw] @min-[440px]:border-[.45cqw]" style={{ borderColor: MAIN }} />
            )}
            {i.value ? (
              <p className={`${SMALL} font-semibold @min-[440px]:mt-[1.4cqw]`} style={{ color: WORDS }}>
                {i.value}
              </p>
            ) : null}
            <h3 className={`${TITLE} ${i.value ? "mt-0.5" : "pt-1 @min-[440px]:mt-[1.4cqw] @min-[440px]:pt-0"}`}>{i.title}</h3>
            {i.text ? <p className={`mt-1 ${SMALL} text-muted`}>{i.text}</p> : null}
          </li>
        ))}
      </ol>
    );
  if (s.layout === "team")
    return (
      <ul className={`grid grid-cols-2 gap-5 @min-[440px]:gap-[3cqw] ${COLS[n]}`}>
        {items.map((i, k) => (
          <li key={k}>
            {i.image ? (
              <Img id={i.image} className="aspect-square w-full max-w-40 rounded-xl object-cover" />
            ) : (
              <span aria-hidden className="brand-head flex aspect-square w-full max-w-40 items-center justify-center rounded-xl text-[28px] font-semibold @min-[440px]:text-[clamp(18px,3.6cqw,36px)]" style={{ background: SOFT, color: WORDS }}>
                {i.title.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
              </span>
            )}
            <h3 className={`mt-3 ${TITLE}`}>{i.title}</h3>
            {i.text ? <p className={`${SMALL} text-muted`}>{i.text}</p> : null}
          </li>
        ))}
      </ul>
    );
  return (
    <ul className={`grid gap-3 @min-[440px]:gap-[1.6cqw] ${cols(n, 4)}`}>
      {items.map((i, k) => (
        <li key={k} className="border-t-[3px] p-4 @min-[440px]:min-h-[15cqw] @min-[440px]:p-[2.2cqw]" style={{ background: SOFT, borderColor: MAIN, borderRadius: "0 0 var(--b-radius, 8px) var(--b-radius, 8px)" }}>
          <h3 className={TITLE}>{i.title}</h3>
          {i.value ? <p className={`${SMALL} font-medium`} style={{ color: WORDS }}>{i.value}</p> : null}
          {i.text ? <p className={`mt-1.5 ${SMALL} text-muted`}>{i.text}</p> : null}
        </li>
      ))}
    </ul>
  );
}

/** The cover's own drawing when it has no picture: rings in the brand's color. */
const Rings = () => (
  <svg aria-hidden viewBox="0 0 400 540" preserveAspectRatio="xMaxYMax slice" className="absolute inset-0 size-full" fill="none" strokeWidth={26} style={{ stroke: ON }}>
    {[70, 140, 210, 280, 350].map((r, i) => (
      <circle key={r} cx={400} cy={540} r={r} strokeOpacity={0.3 - i * 0.05} />
    ))}
    <circle cx={400} cy={540} r={36} stroke="none" style={{ fill: "var(--b-accent, #ffffff)" }} />
  </svg>
);
