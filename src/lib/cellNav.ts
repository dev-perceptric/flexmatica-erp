// Moving between cells in a list with the keyboard, like a spreadsheet. Pure, so it can be tested.

export type Cell = { row: string; col: string };

/**
 * The cell `dr` rows down and `dc` columns right of `from`, kept inside the table. Moving right off the last
 * column wraps to the next row's first column, and left off the first wraps back, so Tab walks every cell.
 */
export function moveCell(rows: string[], cols: string[], from: Cell, dr: number, dc: number): Cell | null {
  let r = rows.indexOf(from.row);
  let c = cols.indexOf(from.col);
  if (r < 0 || c < 0 || !rows.length || !cols.length) return null;
  c += dc;
  if (c >= cols.length) {
    if (r + 1 >= rows.length) return { row: rows[r]!, col: cols[cols.length - 1]! };
    r += 1;
    c = 0;
  } else if (c < 0) {
    if (r === 0) return { row: rows[0]!, col: cols[0]! };
    r -= 1;
    c = cols.length - 1;
  }
  r = Math.max(0, Math.min(rows.length - 1, r + dr));
  return { row: rows[r]!, col: cols[c]! };
}

/** Whether a key press is a character that should start editing a cell with that character, like a spreadsheet. */
export const startsTyping = (e: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean }) => e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== " ";
