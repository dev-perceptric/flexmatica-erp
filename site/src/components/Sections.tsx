"use client";

import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { GROUPS, LINKS, WHO } from "@/content";
import { Icon } from "./icons";
import { useJump } from "./Moving";
import { PICTURES } from "./Panels";

const WHO_IDS = WHO.map((w) => w.id), GROUP_IDS = GROUPS.map((g) => g.id);

// One tab per kind of business.
export function Industries() {
  const [at, setAt] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  useJump(WHO_IDS, setAt);
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? WHO.length - 1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (at + step) % WHO.length;
    setAt(next);
    tabs.current[next]?.focus();
  };
  return (
    <>
      <div role="tablist" aria-label="Kinds of business" className="pills" onKeyDown={onKey}>
        {WHO.map((w, i) => <button key={w.id} ref={(el) => { tabs.current[i] = el; }} type="button" role="tab" id={w.id} aria-controls={`${w.id}-panel`} aria-selected={i === at} tabIndex={i === at ? 0 : -1} onClick={() => setAt(i)}>{w.name}</button>)}
      </div>
      {WHO.map((w, i) => (
        <div key={w.id} role="tabpanel" id={`${w.id}-panel`} aria-labelledby={w.id} hidden={i !== at}>
          <div className="fit">
            <div><h3>{w.say}</h3><a href={LINKS.demo} className="btn line">Get a demo</a></div>
            <img src={`/photos/${w.id}.webp`} alt={w.alt} width={900} height={680} loading="lazy" />
          </div>
          <ul className="points">{w.points.map(([icon, name, text]) => <li key={name}><h4><span className="chip"><Icon name={icon} size={15} /></span>{name}</h4><p>{text}</p></li>)}</ul>
        </div>
      ))}
    </>
  );
}

// Six modules beside one picture. The one in the middle of the screen, or the last one pointed at, lights up.
export function Modules() {
  const [at, setAt] = useState(0);
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  useJump(GROUP_IDS, setAt);
  useEffect(() => {
    const seen = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) setAt(rows.current.indexOf(e.target as HTMLLIElement)); }), { rootMargin: "-42% 0px -57% 0px" });
    rows.current.forEach((r) => r && seen.observe(r));
    return () => seen.disconnect();
  }, []);
  return (
    <div className="mods">
      <ul>{GROUPS.map((g, i) => (
        <li key={g.id} id={g.id} ref={(el) => { rows.current[i] = el; }} className={i === at ? "on" : ""} onPointerEnter={(e) => { if (e.pointerType === "mouse") setAt(i); }}>
          <h3>{g.name}</h3>
          <div><p>{g.line}</p><dl>{g.features.map((f) => <Fragment key={f.name}><dt>{f.name}{f.soon && <span className="tag">Coming soon</span>}</dt><dd>{f.text}</dd></Fragment>)}</dl></div>
        </li>
      ))}</ul>
      <div className="shot"><div>{GROUPS.map((g, i) => <div key={g.id} inert={i !== at}>{PICTURES[g.id]}</div>)}</div><p>Drawings with made-up companies. The buttons work.</p></div>
    </div>
  );
}
