import { getDocumentProxy, getResolvedPDFJS } from "unpdf";
import { drawnLines, itemsToView, viewSize, writableLines, type DrawOp, type HRule, type PageLayout, type Widget } from "./fields.ts";

// Where a PDF's words, lines and form fields sit, read with pdf.js in the browser. Reading only: the file never changes.

type Annotation = { annotationType?: number; subtype?: string; fieldType?: string; fieldName?: string; rect?: number[]; checkBox?: boolean; required?: boolean; fieldFlags?: number; hidden?: boolean };

/** Every page of a PDF. Throws when it can't be opened or has too many pages. */
export async function readLayout(bytes: Uint8Array, maxPages = 100): Promise<{ pages: PageLayout[]; sizes: { width: number; height: number }[] }> {
  let doc: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    doc = await getDocumentProxy(new Uint8Array(bytes));
  } catch {
    throw new Error("This PDF could not be opened");
  }
  if (doc.numPages > maxPages) throw new Error(`Contracts can have up to ${maxPages} pages`);
  // pdf.js's drawing step names, by number; without them no lines are read and the words still are.
  const names = await getResolvedPDFJS()
    .then((m) => Object.fromEntries(Object.entries(m.OPS as Record<string, number>).map(([k, v]) => [v, k])) as Record<number, string>)
    .catch(() => null);
  const total = doc.numPages;
  const readLines = (n: number) => Boolean(names) && (total <= 40 || n <= 3 || n > total - 12);
  try {
    const pages: PageLayout[] = [];
    for (let n = 1; n <= total; n++) {
      const page = await doc.getPage(n);
      const [x0 = 0, y0 = 0, x1 = 612, y1 = 792] = page.view;
      const box = { x0, y0, x1, y1, rotate: page.rotate || 0 };
      const content = await page.getTextContent();
      const items = itemsToView(box, content.items.filter((i): i is typeof i & { str: string; transform: number[]; width: number; height: number } => "str" in i));
      const anns = ((await page.getAnnotations().catch(() => [])) as Annotation[]).filter((a) => a.subtype === "Widget" && !a.hidden && Array.isArray(a.rect) && a.rect.length === 4);
      const widgets: Widget[] = anns.map((a) => ({ type: a.fieldType ?? "", name: a.fieldName ?? "", rect: a.rect as [number, number, number, number], checkBox: Boolean(a.checkBox), required: Boolean(a.required || ((a.fieldFlags ?? 0) & 2)) }));
      let rules: HRule[] = [];
      if (readLines(n)) {
        const list = await page.getOperatorList().catch(() => null);
        if (list && names) {
          const ops: DrawOp[] = list.fnArray.map((fn, i) => {
            const args = list.argsArray[i];
            const name = names[fn] ?? String(fn);
            // A path says how it's painted by number too.
            return { fn: name, args: name === "constructPath" && Array.isArray(args) ? [names[args[0] as number] ?? args[0], ...args.slice(1)] : args };
          });
          rules = writableLines(box, drawnLines(box, ops));
        }
      }
      pages.push({ page: n, box, items, widgets, rules });
      page.cleanup();
    }
    return { pages, sizes: pages.map((p) => viewSize(p.box)) };
  } finally {
    await doc.loadingTask.destroy().catch(() => {});
  }
}
