import { Plus } from "./Icons";
import { Td, Th } from "./ui";

export type SheetCol = { label: string; icon?: React.ReactNode; right?: boolean; width?: number; hideLabel?: boolean };
export type SheetRow = { key: string; open?: () => void; cells: React.ReactNode[] };

/** A small table inside a record or a settings page. Like the big lists it opens ready: the header, a first line that
 *  creates one, and empty lines under what's there. The first cell opens the row. */
export function Sheet({ label, cols, rows, add, lines = 6, min = 520 }: { label: string; cols: SheetCol[]; rows: SheetRow[]; add?: { label: string; run: () => void }; lines?: number; min?: number }) {
  const spare = Math.max(rows.length ? 1 : 0, lines - rows.length - (add ? 1 : 0));
  return (
    <div className="mt-2 overflow-x-auto rounded-lg border border-line">
      <table aria-label={label} className="w-full text-left" style={{ minWidth: min }}>
        <thead>
          <tr>
            {cols.map((c) => (
              <Th key={c.label} icon={c.hideLabel ? undefined : c.icon} className={c.right ? "text-right" : ""} style={c.width ? { width: c.width } : undefined}>
                {c.hideLabel ? <span className="sr-only">{c.label}</span> : c.label}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td]:border-b-0">
          {rows.map((r) => (
            <tr key={r.key} className={r.open ? "cursor-pointer hover:bg-hover" : ""} onClick={r.open ? (e) => !(e.target as HTMLElement).closest("button, a, input, [role=menu]") && r.open!() : undefined}>
              {r.cells.map((cell, i) => (
                <Td key={i} className={cols[i]!.right ? "text-right" : ""}>
                  {!i && r.open ? (
                    <button type="button" onClick={r.open} className="block w-full text-left font-medium wrap-anywhere">
                      {cell}
                    </button>
                  ) : (
                    cell
                  )}
                </Td>
              ))}
            </tr>
          ))}
          {add ? (
            <tr>
              <Td colSpan={cols.length} className="!p-0">
                <button type="button" onClick={add.run} className="flex h-8 w-full items-center gap-1.5 px-2 text-left text-muted transition-colors duration-[var(--duration-fast)] hover:bg-hover hover:text-ink">
                  <Plus size={14} /> {add.label}
                </button>
              </Td>
            </tr>
          ) : null}
          {Array.from({ length: spare }, (_, n) => (
            <tr key={`line:${n}`} data-blank aria-hidden>
              {cols.map((c) => (
                <Td key={c.label}>{null}</Td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
