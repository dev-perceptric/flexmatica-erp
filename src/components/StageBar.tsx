import { Loader } from "./Loader";
import type { StageRow } from "@/lib/pipelines";

/** A deal's way through the pipeline, one bar per stage. Pick a stage to move it. */
export function StageBar({ stages, current, onPick, busy = null }: { stages: StageRow[]; current: string; onPick: (key: string) => void; busy?: string | null }) {
  const at = stages.findIndex((s) => s.key === current);
  return (
    <div className="overflow-x-auto">
      <ol className="grid min-w-[420px] gap-1.5" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }} aria-label="Stage" aria-busy={busy ? true : undefined}>
        {stages.map((st, i) => {
          const won = st.kind === "won";
          const lost = st.kind === "lost";
          const on = st.key === current;
          const passed = i < at && !won && !lost;
          const bar = on ? (won ? "bg-success" : lost ? "bg-danger" : "bg-ink") : passed ? "bg-scrim" : "bg-line group-hover:bg-line-strong";
          return (
            <li key={st.key} className="min-w-0">
              <button type="button" disabled={Boolean(busy)} onClick={() => !on && onPick(st.key)} aria-current={on ? "step" : undefined} className="group block w-full rounded-xs pt-1 text-left disabled:cursor-progress">
                <span className={`block h-1 transition-colors ${bar}`} />
                <span className="mt-2 flex items-baseline gap-1.5 text-[12px]">
                  <span className={`wrap-anywhere ${on ? "font-medium text-ink" : passed ? "text-body" : "text-muted group-hover:text-ink"}`}>{st.name}</span>
                  {busy === st.key ? <Loader size={3} className="shrink-0 self-center text-faint" /> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
