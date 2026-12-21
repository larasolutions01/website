/**
 * ContainerIQ import — older and less common formats, loaded only when needed.
 *
 *  - Spreadsheets SheetJS reads: .xls (Excel 97–2003), .xlsb, .ods, .fods,
 *    Apple Numbers, Excel 2003 XML.
 *  - Old Word .doc: text from the document's piece table (Word 97+), with
 *    table cells (cell marks) turned back into rows.
 *  - Outlook .msg: the message body plus its attachments (read in turn).
 *
 * SheetJS is installed from its official distribution (0.20.3), not the stale
 * npm copy. Everything runs in the browser.
 */
import * as XLSX from "xlsx";
import { tablesToText, type ReadResult, type Table } from "./readers";

/** Spreadsheets of any kind SheetJS understands → one table per sheet (cells as displayed). */
export function readSpreadsheet(bytes: Uint8Array): ReadResult {
  const wb = XLSX.read(bytes, { type: "array", cellDates: false, dense: true });
  const tables: Table[] = wb.SheetNames.map((name) => {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name]!, { header: 1, raw: false, defval: "", blankrows: true }) as unknown[][];
    return { name: `Sheet "${name}"`, rows: rows.map((r) => r.map((c) => String(c ?? "").trim())) };
  });
  return { tables, text: tablesToText(tables) };
}

type CfbEntry = { name: string; content?: Uint8Array | number[] | null; type?: number };
type Cfb = { FileIndex: CfbEntry[]; FullPaths: string[] };

const bytesOf = (c: CfbEntry["content"]) => (c ? (c instanceof Uint8Array ? c : Uint8Array.from(c)) : new Uint8Array());
function findStream(cfb: Cfb, name: string): Uint8Array | null {
  const i = cfb.FileIndex.findIndex((e) => e.name === name && e.type === 2);
  return i >= 0 ? bytesOf(cfb.FileIndex[i]!.content) : null;
}

/** What an OLE compound file holds: a workbook, a Word document, an Outlook message, or something else. */
export function cfbKind(bytes: Uint8Array): "sheet" | "doc" | "msg" | "other" {
  try {
    const cfb = XLSX.CFB.read(bytes, { type: "array" }) as unknown as Cfb;
    const names = new Set(cfb.FileIndex.map((e) => e.name));
    if (names.has("Workbook") || names.has("Book")) return "sheet";
    if (names.has("WordDocument")) return "doc";
    if (names.has("__properties_version1.0") || [...names].some((n) => n.startsWith("__substg1.0_"))) return "msg";
  } catch {
    /* not readable */
  }
  return "other";
}

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

/**
 * Word 97–2003 text via the piece table (FIB → Clx → PlcPcd). Each piece is
 * either 8-bit (Windows-1252) or UTF-16. Throws if the file isn't Word 97+.
 */
export function docText(word: Uint8Array, table0: Uint8Array | null, table1: Uint8Array | null): string {
  if (u16(word, 0) !== 0xa5ec) throw new Error("not a Word 97+ document");
  const flags = u16(word, 0x0a);
  if (flags & 0x0100) throw new Error("encrypted document");
  const table = flags & 0x0200 ? table1 : table0;
  if (!table) throw new Error("table stream missing");
  // FIB: base (32) | csw + FibRgW | cslw + FibRgLw | cbRgFcLcb + FibRgFcLcb (fcClx is the 34th pair → uint32 #66).
  const csw = u16(word, 32);
  const cslwAt = 34 + csw * 2;
  const cslw = u16(word, cslwAt);
  const rgFcLcb = cslwAt + 2 + cslw * 4 + 2;
  const fcClx = u32(word, rgFcLcb + 66 * 4);
  const lcbClx = u32(word, rgFcLcb + 67 * 4);
  let p = fcClx;
  const end = fcClx + lcbClx;
  while (p < end && table[p] === 0x01) p += 3 + u16(table, p + 1); // skip Prc (property modifiers)
  if (table[p] !== 0x02) throw new Error("piece table not found");
  const lcb = u32(table, p + 1);
  const plc = p + 5;
  const n = Math.floor((lcb - 4) / 12);
  const cp = (i: number) => u32(table, plc + i * 4);
  const cp1252 = new TextDecoder("windows-1252");
  const utf16 = new TextDecoder("utf-16le");
  let text = "";
  for (let i = 0; i < n; i++) {
    const count = cp(i + 1) - cp(i);
    if (count <= 0 || count > 5_000_000) continue;
    const pcd = plc + (n + 1) * 4 + i * 8;
    const fcRaw = u32(table, pcd + 2);
    const compressed = (fcRaw & 0x40000000) !== 0;
    const fc = fcRaw & 0x3fffffff;
    text += compressed ? cp1252.decode(word.subarray(fc / 2, fc / 2 + count)) : utf16.decode(word.subarray(fc, fc + count * 2));
  }
  // Field codes: keep the shown result, drop the instruction ({ HYPERLINK … }).
  return text.replace(/\x13[^\x13\x14\x15]*\x14/g, "").replace(/\x13[^\x13\x14\x15]*\x15/g, "").replace(/[\x14\x15\x01\x08]/g, "");
}

/** Word text with \r paragraphs and \x07 cell marks → tables + lines. */
export function docStructure(text: string): ReadResult {
  const tables: Table[] = [];
  const lines: string[] = [];
  let cells: string[] = []; // cells of the table being read, in order (row ends are empty marks)
  let buf = "";
  let inTable = false;
  const finishTable = () => {
    if (!cells.length) return;
    // The first row ends at the first empty mark; every row then has that many cells plus a row-end mark.
    const n = Math.max(1, cells.indexOf(""));
    const rows: string[][] = [];
    for (let i = 0; i < cells.length; ) {
      const row = cells.slice(i, i + n);
      if (row.some(Boolean)) rows.push(row);
      i += n;
      if (cells[i] === "") i++;
    }
    if (rows.length) tables.push({ name: `Table ${tables.length + 1}`, rows });
    cells = [];
  };
  for (const ch of text) {
    if (ch === "\x07") {
      cells.push(buf.replace(/\s+/g, " ").trim());
      buf = "";
      inTable = true;
    } else if (ch === "\r") {
      if (inTable && buf.trim() === "" ) continue;
      if (inTable && cells.length && cells[cells.length - 1] === "") {
        // A normal paragraph right after a row end: the table is over.
        finishTable();
        inTable = false;
      }
      if (inTable) buf += " ";
      else {
        const t = buf.replace(/[\x0b\x0c]/g, " ").replace(/\s+/g, " ").trim();
        if (t) lines.push(t);
        buf = "";
      }
    } else buf += ch === "\x0b" || ch === "\x0c" ? " " : ch;
  }
  finishTable();
  const last = buf.replace(/\s+/g, " ").trim();
  if (last) lines.push(last);
  return { tables, text: [lines.join("\n"), tablesToText(tables)].filter(Boolean).join("\n\n") };
}

/** Old Word .doc → tables and text. */
export function readDoc(bytes: Uint8Array): ReadResult {
  const cfb = XLSX.CFB.read(bytes, { type: "array" }) as unknown as Cfb;
  const word = findStream(cfb, "WordDocument");
  if (!word) throw new Error("not a Word document");
  return docStructure(docText(word, findStream(cfb, "0Table"), findStream(cfb, "1Table")));
}

/** Outlook .msg → body text plus attachments (name + bytes) for the caller to read. */
export function readMsg(bytes: Uint8Array): { text: string; attachments: { name: string; bytes: Uint8Array }[] } {
  const cfb = XLSX.CFB.read(bytes, { type: "array" }) as unknown as Cfb;
  const utf16 = new TextDecoder("utf-16le");
  const cp1252 = new TextDecoder("windows-1252");
  const str = (b: Uint8Array | null, unicode: boolean) => (b ? (unicode ? utf16 : cp1252).decode(b).replace(/\0+$/, "") : "");
  // Top-level properties only (attachments have their own storages).
  const top = (prop: string) => {
    const i = cfb.FullPaths.findIndex((p) => /^Root Entry\/__substg1\.0_/i.test(p) && p.split("/").length === 2 && p.endsWith(prop));
    return i >= 0 ? bytesOf(cfb.FileIndex[i]!.content) : null;
  };
  const subject = str(top("0037001F"), true) || str(top("0037001E"), false);
  let body = str(top("1000001F"), true) || str(top("1000001E"), false);
  if (!body) {
    const html = top("10130102");
    if (html) body = new TextDecoder("utf-8").decode(html).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  }
  const attachments: { name: string; bytes: Uint8Array }[] = [];
  const folders = [...new Set(cfb.FullPaths.map((p) => p.match(/^Root Entry\/(__attach_version1\.0_#[0-9A-F]{8})\//i)?.[1]).filter(Boolean))] as string[];
  for (const f of folders) {
    const get = (prop: string) => {
      const i = cfb.FullPaths.findIndex((p) => p.startsWith(`Root Entry/${f}/`) && p.endsWith(prop));
      return i >= 0 ? bytesOf(cfb.FileIndex[i]!.content) : null;
    };
    const data = get("37010102");
    if (!data?.length) continue;
    const name = str(get("3707001F"), true) || str(get("3704001F"), true) || str(get("3707001E"), false) || str(get("3704001E"), false) || "attachment";
    attachments.push({ name, bytes: data });
  }
  return { text: [subject, body].filter(Boolean).join("\n\n"), attachments };
}
