/**
 * ContainerIQ import — rebuild table rows from PDF text positions.
 *
 * A text PDF has no tables, only positioned text. Items on the same baseline
 * form a row; big horizontal gaps split cells. Once the cargo header row is
 * found, every later cell is assigned to the header column it sits under, so
 * the result is an ordinary table for the same column mapping as Excel/Word.
 */
import { classifyHeader, detectDimUnit, detectWeightUnit, mapHeader, parseNum, TOTAL_ROW, type HeaderMap } from "./extract";
import type { Table } from "./readers";

export interface TextItem {
  str: string;
  /** Left edge and baseline, PDF units (y grows upwards). */
  x: number;
  y: number;
  w: number;
  /** Font height. */
  h: number;
  page: number;
}

interface Cell {
  text: string;
  x0: number;
  x1: number;
}

/** Group text items into lines of cells (top to bottom, page by page). */
export function linesFromItems(items: TextItem[]): Cell[][] {
  const lines: Cell[][] = [];
  const pages = [...new Set(items.map((i) => i.page))].sort((a, b) => a - b);
  for (const page of pages) {
    const onPage = items.filter((i) => i.page === page && i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: TextItem[][] = [];
    for (const it of onPage) {
      const tol = Math.max(2, it.h * 0.45);
      const row = rows.find((r) => Math.abs(r[0]!.y - it.y) <= tol);
      if (row) row.push(it);
      else rows.push([it]);
    }
    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      const cells: Cell[] = [];
      for (const it of row) {
        const last = cells[cells.length - 1];
        const gap = last ? it.x - last.x1 : Infinity;
        // A gap wider than about one character height starts a new cell.
        if (last && gap < Math.max(3, it.h * 0.9)) {
          last.text += (gap > it.h * 0.15 && !last.text.endsWith(" ") && !it.str.startsWith(" ") ? " " : "") + it.str;
          last.x1 = Math.max(last.x1, it.x + it.w);
        } else cells.push({ text: it.str, x0: it.x, x1: it.x + it.w });
      }
      lines.push(cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, " ").trim() })).filter((c) => c.text));
    }
  }
  return lines.filter((l) => l.length);
}

interface Column {
  x0: number;
  x1: number;
  /** Full heading: any group heading above the column plus its own lines ("Dimensions (cm) … L"). */
  label: string;
  /** The column's own heading: its lowest header line ("L", "Gr. Wt"). */
  primary: string;
}

type HCell = Cell & { line: number };
const mid = (c: { x0: number; x1: number }) => (c.x0 + c.x1) / 2;
const touches = (a: { x0: number; x1: number }, b: { x0: number; x1: number }) => a.x0 < b.x1 + 3 && a.x1 > b.x0 - 3;

/** How many separate columns a set of cells makes (cells that overlap horizontally count as one). */
function distinctColumns(list: HCell[]) {
  const groups: { x0: number; x1: number }[] = [];
  for (const c of [...list].sort((a, b) => a.x0 - b.x0)) {
    const g = groups.find((k) => touches(k, c));
    if (g) {
      g.x0 = Math.min(g.x0, c.x0);
      g.x1 = Math.max(g.x1, c.x1);
    } else groups.push({ x0: c.x0, x1: c.x1 });
  }
  return groups.length;
}

/**
 * Header cells from one or more lines → columns. A wide heading sitting over
 * two or more narrower headings ("Dimensions / Weight (Each)" over "L | W | H |
 * Nt. Wt | Gr. Wt") is a group heading, not a column: it's added to the label
 * of each column under it, and the narrow headings become the columns. That
 * keeps every column in its own place, so nothing piles into a neighbour.
 */
function columnsOf(band: Cell[][]): Column[] {
  const cells: HCell[] = band.flatMap((l, line) => l.map((c) => ({ ...c, line })));
  // Decide from the narrowest heading up, ignoring headings already found to be groups: a group heading
  // can sit over other group headings ("LXWxH in cm" over "Dimensions / Weight" over "L | W | H").
  const groups: HCell[] = [];
  for (const c of [...cells].sort((a, b) => a.x1 - a.x0 - (b.x1 - b.x0))) {
    const under = cells.filter((d) => d !== c && !groups.includes(d) && d.line !== c.line && d.x1 - d.x0 < c.x1 - c.x0 && mid(d) >= c.x0 - 2 && mid(d) <= c.x1 + 2);
    if (distinctColumns(under) >= 2) groups.push(c);
  }
  const cols: { x0: number; x1: number; parts: HCell[] }[] = [];
  for (const c of cells.filter((x) => !groups.includes(x)).sort((a, b) => a.line - b.line || a.x0 - b.x0)) {
    const hit = cols.find((k) => touches(k, c));
    if (hit) {
      hit.x0 = Math.min(hit.x0, c.x0);
      hit.x1 = Math.max(hit.x1, c.x1);
      hit.parts.push(c);
    } else cols.push({ x0: c.x0, x1: c.x1, parts: [c] });
  }
  cols.sort((a, b) => a.x0 - b.x0);
  // Widened columns may now touch their neighbours: merge those.
  const merged: typeof cols = [];
  for (const k of cols) {
    const last = merged[merged.length - 1];
    if (last && k.x0 < last.x1 - 2) {
      last.x1 = Math.max(last.x1, k.x1);
      last.parts.push(...k.parts);
    } else merged.push({ ...k, parts: [...k.parts] });
  }
  return merged.map((k) => {
    const own = [...k.parts].sort((a, b) => a.line - b.line || a.x0 - b.x0);
    const lowest = Math.max(...own.map((p) => p.line));
    const over = groups.filter((g) => mid(k) >= g.x0 - 2 && mid(k) <= g.x1 + 2).sort((a, b) => a.line - b.line);
    return {
      x0: k.x0,
      x1: k.x1,
      label: [...over, ...own].map((p) => p.text).join(" "),
      // Under a group heading, the column is named by its lowest line ("L"); otherwise by all its own lines ("NET WEIGHT IN KG.").
      primary: (over.length ? own.filter((p) => p.line === lowest) : own).map((p) => p.text).join(" "),
    };
  });
}

/** Header text for the table: the column's own heading plus any unit from the group heading ("L (cm)"). */
function headerText(c: Column) {
  const f = classifyHeader(c.primary);
  if (!f) return c.label;
  const unit = ["dims", "length", "width", "height"].includes(f) ? detectDimUnit(c.label) : ["weight", "netWeight", "totalWeight", "topLoad"].includes(f) ? detectWeightUnit(c.label) : null;
  return unit && !c.primary.toLowerCase().includes(unit) ? `${c.primary} (${unit})` : c.primary;
}

/**
 * The cargo header: one line, or up to five lines whose labels stack in
 * columns ("GROSS" / "WEIGHT IN" / "KG.", or a group heading over L / W / H).
 * Best score wins; on a tie the shorter header.
 */
function findHeaderBand(lines: Cell[][]): { start: number; span: number; columns: Column[]; map: HeaderMap } | null {
  let best: { start: number; span: number; columns: Column[]; map: HeaderMap } | null = null;
  for (let i = 0; i < Math.min(lines.length, 160); i++)
    for (let span = 1; span <= 5 && i + span <= lines.length; span++) {
      const columns = columnsOf(lines.slice(i, i + span));
      const map = mapHeader(
        columns.map((c) => c.primary),
        columns.map((c) => c.label),
      );
      if (map.score && (!best || map.score > best.map.score || (map.score === best.map.score && span < best.span))) best = { start: i, span, columns, map };
    }
  return best;
}

/** A line of item detail rather than an item name (lot numbers, ranges, codes…). */
const DETAIL = /^(lot|batch|serial|s\/n|sr\.?\s*no|range|size|hs|hsn|chhd|code|marks|po\b|order|item\s*\d|\()/i;
/** A sub-item ("a) …", "- …", "• …") or a wrapped continuation ("120 each) (ITEM 31)"). */
const SUBITEM = /^\s*([a-z]\)|\([a-z0-9]{1,3}\)|[-•*–·]\s|\d{1,2}\)\s)/i;
const continuation = (t: string) => (t.match(/\)/g)?.length ?? 0) > (t.match(/\(/g)?.length ?? 0);
/** "n.1 Tie Rod set consists of:" → "Tie Rod set"; "N. 3 Gasket …" → "Gasket …". */
const cleanTitle = (t: string) =>
  t
    .replace(/^\s*n\s*\.?\s*\d+\s+/i, "")
    .replace(/\s*(consists?\s+of|contains?|comprising|including)\s*:?\s*$/i, "")
    .replace(/[:;,\s]+$/, "")
    .trim();

/**
 * Lines → one table aligned to the cargo header's columns (or plain lines if
 * there's no header). Items often span several lines — a name above the line
 * with the numbers, packing notes below it — so each numbered line becomes one
 * row named after the nearest item title above it, with the packing text of
 * the whole item.
 */
export function tableFromLines(lines: Cell[][]): { table: Table; text: string } {
  const text = lines.map((l) => l.map((c) => c.text).join("  ")).join("\n");
  const band = findHeaderBand(lines);
  if (!band) return { table: { name: "PDF", rows: lines.map((l) => l.map((c) => c.text)) }, text };

  const { columns, map } = band;
  const centers = columns.map((c) => (c.x0 + c.x1) / 2);
  const columnOf = (c: Cell) => {
    // Most horizontal overlap with a header column, else the nearest column centre.
    let best = -1;
    let bestOverlap = 0;
    columns.forEach((h, i) => {
      const o = Math.min(c.x1, h.x1) - Math.max(c.x0, h.x0);
      if (o > bestOverlap) {
        bestOverlap = o;
        best = i;
      }
    });
    if (best >= 0) return best;
    const mid = (c.x0 + c.x1) / 2;
    return centers.reduce((bi, x, i) => (Math.abs(x - mid) < Math.abs(centers[bi]! - mid) ? i : bi), 0);
  };
  const align = (line: Cell[]) => {
    const row = columns.map(() => "");
    for (const c of line) {
      const i = columnOf(c);
      row[i] = row[i] ? `${row[i]} ${c.text}` : c.text;
    }
    return row;
  };

  const { name: nameCol, qty: qtyCol, category: catCol } = map.cols;
  const sizeCols = [map.cols.dims, map.cols.length, map.cols.width, map.cols.height].filter((c): c is number => c !== undefined);
  const numberCols = [map.cols.weight, map.cols.totalWeight, map.cols.netWeight, ...sizeCols, qtyCol].filter((c): c is number => c !== undefined);
  const isAnchor = (row: string[]) => numberCols.some((c) => parseNum(row[c]) !== null);
  /** An item title in the description column (not a detail, sub-item or wrapped continuation). */
  const titleOf = (row: string[]) => {
    const t = nameCol !== undefined ? (row[nameCol] ?? "").trim() : "";
    return t && /[a-z]{3}/i.test(t) && !DETAIL.test(t) && !TOTAL_ROW.test(t) && !SUBITEM.test(t) && !continuation(t) ? t : null;
  };
  /** Of the titles above an item, a set heading ("… consists of:") wins, else the nearest. */
  const pickTitle = (list: string[]) => list.find((t) => /(consists?\s+of|contains?|comprising|set\s+of)\s*:?\s*$/i.test(t)) ?? list[list.length - 1];

  // Packing notes ("On 2 Pallets", "Plywood Box") live in the package-type column, or else in the package-count column.
  const noteCol = catCol ?? qtyCol;
  const noteOf = (row: string[]) => {
    const t = noteCol !== undefined ? (row[noteCol] ?? "").trim() : "";
    return /[a-z]{3}/i.test(t) ? t : "";
  };
  const out: string[][] = [];
  let titles: string[] = [];
  let packing: string[] = [];
  /** A package type stated once (e.g. "Plywood Box" under the package count) applies to lines that don't say. */
  let docPacking = "";
  let current: string[] | null = null;
  for (const row of lines.slice(band.start + band.span).map(align)) {
    const first = row.find((c) => c.trim()) ?? "";
    if (TOTAL_ROW.test(first) || (nameCol !== undefined && TOTAL_ROW.test(row[nameCol] ?? ""))) {
      out.push(row);
      current = null;
      titles = [];
      packing = [];
      continue;
    }
    if (isAnchor(row)) {
      const next = [...row];
      // In a table with size columns, a numbers-only row without sizes is a totals row: it keeps its own (empty) name.
      const summary = map.hasDims && !sizeCols.some((c) => parseNum(row[c]) !== null) && !titleOf(row);
      if (nameCol !== undefined && !summary) next[nameCol] = cleanTitle(titleOf(row) ?? pickTitle(titles) ?? row[nameCol] ?? "");
      if (noteCol !== undefined && !summary) {
        const notes = packing.length || noteOf(row) ? packing : docPacking ? [docPacking] : [];
        next[noteCol] = [...notes, row[noteCol]].filter(Boolean).join(" ");
      }
      out.push(next);
      current = summary ? null : next;
      titles = [];
      packing = [];
      continue;
    }
    // A detail line: a new item's title ends the previous item; packing notes join the current item.
    const title = titleOf(row);
    if (title) {
      current = null;
      titles.push(title);
    }
    const note = noteOf(row);
    if (note) {
      docPacking ||= note;
      if (current && noteCol !== undefined) current[noteCol] = [current[noteCol], note].filter(Boolean).join(" ");
      else packing.push(note);
    }
  }
  return { table: { name: "PDF", rows: [columns.map(headerText), ...out] }, text };
}

/** Text items → a table plus plain text. */
export function pdfToTable(items: TextItem[]) {
  return tableFromLines(linesFromItems(items));
}
