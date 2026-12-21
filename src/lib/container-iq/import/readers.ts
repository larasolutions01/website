/**
 * ContainerIQ import — read tables and text out of documents, entirely in the
 * browser (no upload). Zip-based formats (.xlsx, .docx, .pptx, OpenDocument)
 * are opened with fflate and scanned with small, forgiving parsers; HTML, RTF,
 * CSV and JSON are parsed from text. Old binary formats live in legacy.ts.
 */
import { strFromU8, unzipSync } from "fflate";

export interface Table {
  /** Where it came from, e.g. 'Sheet "Packing list"' or "Table 2". */
  name: string;
  rows: string[][];
}

export interface ReadResult {
  tables: Table[];
  /** All readable text (tables flattened to lines), for free-text matching and the optional AI reader. */
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", times: "×", deg: "°", ndash: "–", mdash: "—" };
export const decodeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

const attr = (attrs: string, name: string) => {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name.replace(":", "\\:")}="([^"]*)"`));
  return m ? decodeXml(m[1]!) : "";
};

/** Text of all <t> runs inside an XML fragment (shared strings, inline strings). */
const runsText = (xml: string) => [...xml.matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => decodeXml(m[1]!)).join("");

/** "B12" → 1 (zero-based column index). */
const colIndex = (ref: string) => {
  const letters = ref.match(/^[A-Z]+/i)?.[0]?.toUpperCase() ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export const tablesToText = (tables: Table[]) => tables.map((t) => t.rows.map((r) => r.filter(Boolean).join(" | ")).filter(Boolean).join("\n")).join("\n\n");

/** Decode text bytes: BOM-aware, UTF-8 if valid, else Windows-1252 (common for older exports). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

// ── Excel .xlsx ──────────────────────────────────────────────────────────────

/** Excel .xlsx / .xlsm → one table per worksheet, in workbook order. */
export function readXlsx(bytes: Uint8Array): ReadResult {
  const files = unzipSync(bytes, { filter: (f) => f.name.startsWith("xl/") && (f.name.endsWith(".xml") || f.name.endsWith(".rels")) });
  const get = (p: string) => (files[p] ? strFromU8(files[p]!) : "");
  const shared = [...get("xl/sharedStrings.xml").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => runsText(m[1]!));

  const rels = new Map<string, string>();
  for (const m of get("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b([^>]*?)\/?>/g)) rels.set(attr(m[1]!, "Id"), attr(m[1]!, "Target"));
  const resolve = (target: string) => (target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`);
  let sheets = [...get("xl/workbook.xml").matchAll(/<sheet\b([^>]*?)\/?>/g)].map((m) => ({ name: attr(m[1]!, "name"), path: resolve(rels.get(attr(m[1]!, "r:id")) ?? "") }));
  if (!sheets.length) sheets = Object.keys(files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort().map((path, i) => ({ name: `Sheet${i + 1}`, path }));

  const tables: Table[] = [];
  for (const sheet of sheets) {
    const xml = get(sheet.path);
    if (!xml) continue;
    const rows: string[][] = [];
    for (const rm of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row: string[] = [];
      for (const cm of (rm[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const a = cm[1]!;
        const body = cm[2] ?? "";
        const t = attr(a, "t");
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let value = "";
        if (t === "s") value = shared[Number(v)] ?? "";
        else if (t === "inlineStr") value = runsText(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? "");
        else if (t === "b") value = v === "1" ? "TRUE" : "FALSE";
        else value = v !== undefined ? decodeXml(v) : "";
        const ref = attr(a, "r");
        const idx = ref ? colIndex(ref) : row.length;
        while (row.length < idx) row.push("");
        row[idx] = value.trim();
      }
      rows.push(row);
    }
    tables.push({ name: `Sheet "${sheet.name}"`, rows });
  }
  return { tables, text: tablesToText(tables) };
}

// ── Word, OpenDocument, PowerPoint: one XML document reader ─────────────────

interface XmlDocTags {
  table: string;
  row: string;
  cell: string;
  /** Paragraph-like elements (end a line). */
  paras: string[];
  /** Element holding text runs; null = any text inside a paragraph counts. */
  text: string | null;
  tab: string[];
  breaks: string[];
  /** Element for repeated spaces (ODF <text:s text:c="3"/>). */
  space?: string;
  /** Attribute giving how many times a cell repeats (ODF number-columns-repeated). */
  repeat?: string;
}

const TAGS = {
  docx: { table: "w:tbl", row: "w:tr", cell: "w:tc", paras: ["w:p"], text: "w:t", tab: ["w:tab"], breaks: ["w:br", "w:cr"] },
  odf: { table: "table:table", row: "table:table-row", cell: "table:table-cell", paras: ["text:p", "text:h"], text: null, tab: ["text:tab"], breaks: ["text:line-break"], space: "text:s", repeat: "table:number-columns-repeated" },
  pptx: { table: "a:tbl", row: "a:tr", cell: "a:tc", paras: ["a:p"], text: "a:t", tab: [], breaks: ["a:br"] },
} satisfies Record<string, XmlDocTags>;

/** Tables (rows of cell text) and paragraph text from a Word-like XML document (handles nested tables). */
function readXmlDoc(xml: string, tags: XmlDocTags, label = "Table", startIndex = 0): ReadResult {
  const tables: Table[] = [];
  const lines: string[] = [];
  const stack: { rows: string[][]; row: string[] | null; cell: string[] | null; repeat: number }[] = [];
  let para = "";
  let inPara = false;
  let inText = false;
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const names = [tags.table, tags.row, tags.cell, ...tags.paras, ...(tags.text ? [tags.text] : []), ...tags.tab, ...tags.breaks, ...(tags.space ? [tags.space] : [])];
  const re = new RegExp(`<(\\/?)(${names.map(esc).join("|")})(?=[\\s/>])([^>]*?)(\\/?)>|<[^>]+>|([^<]+)`, "g");
  for (const m of xml.matchAll(re)) {
    const [, close, tag, attrs = "", selfClose, text] = m;
    if (text !== undefined) {
      if (tags.text ? inText : inPara) para += decodeXml(text);
      continue;
    }
    if (!tag) continue;
    const top = stack[stack.length - 1];
    if (tags.text && tag === tags.text) inText = !close && !selfClose;
    else if (tags.tab.includes(tag)) para += "\t";
    else if (tags.breaks.includes(tag)) para += " ";
    else if (tag === tags.space) para += " ".repeat(Math.max(1, Number(attr(attrs, "text:c")) || 1));
    else if (tags.paras.includes(tag)) {
      if (!close && !selfClose) {
        para = "";
        inPara = true;
      } else {
        const p = para.replace(/\s+/g, " ").trim();
        if (top?.cell) top.cell.push(p);
        else if (p) lines.push(p);
        para = "";
        inPara = false;
      }
    } else if (tag === tags.table) {
      if (!close && !selfClose) stack.push({ rows: [], row: null, cell: null, repeat: 1 });
      else if (close) {
        const done = stack.pop();
        if (done?.rows.length) tables.push({ name: `${label} ${startIndex + tables.length + 1}`, rows: done.rows });
      }
    } else if (tag === tags.row && top) {
      if (!close && !selfClose) top.row = [];
      else if (top.row) {
        while (top.row.length && !top.row[top.row.length - 1]) top.row.pop();
        top.rows.push(top.row);
        top.row = null;
      }
    } else if (tag === tags.cell && top) {
      if (!close) {
        top.cell = [];
        top.repeat = Math.min(50, Math.max(1, (tags.repeat && Number(attr(attrs, tags.repeat))) || 1));
        if (selfClose) {
          for (let i = 0; i < top.repeat; i++) top.row?.push("");
          top.cell = null;
        }
      } else if (top.cell) {
        const value = top.cell.filter(Boolean).join(" ").trim();
        for (let i = 0; i < top.repeat; i++) top.row?.push(value);
        top.cell = null;
      }
    }
  }
  return { tables, text: [lines.join("\n"), tablesToText(tables)].filter(Boolean).join("\n\n") };
}

/** Word .docx → its tables (rows of cell text) plus all paragraph text. */
export function readDocx(bytes: Uint8Array): ReadResult {
  const files = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" });
  return readXmlDoc(files["word/document.xml"] ? strFromU8(files["word/document.xml"]!) : "", TAGS.docx);
}

/** OpenDocument (.odt, .ods, .odp) → tables and text from content.xml. */
export function readOdf(bytes: Uint8Array): ReadResult {
  const files = unzipSync(bytes, { filter: (f) => f.name === "content.xml" });
  return readXmlDoc(files["content.xml"] ? strFromU8(files["content.xml"]!) : "", TAGS.odf);
}

/** PowerPoint .pptx → tables and text from every slide, in slide order. */
export function readPptx(bytes: Uint8Array): ReadResult {
  const files = unzipSync(bytes, { filter: (f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) });
  const slides = Object.keys(files).sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
  const out: ReadResult = { tables: [], text: "" };
  for (const s of slides) {
    const r = readXmlDoc(strFromU8(files[s]!), TAGS.pptx, "Slide table", out.tables.length);
    out.tables.push(...r.tables);
    out.text += (out.text ? "\n\n" : "") + r.text;
  }
  return out;
}

// ── HTML (web pages, HTML emails, "Excel" files that are really HTML) ───────

export function readHtml(html: string): ReadResult {
  const clean = html.replace(/<(script|style|head|noscript)\b[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  const tables: Table[] = [];
  const lines: string[] = [];
  const stack: { rows: string[][]; row: string[] | null; cell: string | null; span: number }[] = [];
  let line = "";
  const flush = () => {
    const t = line.replace(/\s+/g, " ").trim();
    if (t) lines.push(t);
    line = "";
  };
  for (const m of clean.matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>|([^<]+)/gi)) {
    const [, close, rawTag, attrs = "", text] = m;
    const top = stack[stack.length - 1];
    if (text !== undefined) {
      const t = decodeXml(text);
      if (top?.cell !== null && top?.cell !== undefined) top.cell += t;
      else line += t;
      continue;
    }
    const tag = rawTag!.toLowerCase();
    if (tag === "table") {
      if (!close) {
        flush();
        stack.push({ rows: [], row: null, cell: null, span: 1 });
      } else {
        const done = stack.pop();
        if (done?.rows.length) tables.push({ name: `Table ${tables.length + 1}`, rows: done.rows });
      }
    } else if (tag === "tr" && top) {
      if (!close) top.row = [];
      else if (top.row) {
        top.rows.push(top.row);
        top.row = null;
      }
    } else if ((tag === "td" || tag === "th") && top) {
      if (!close) {
        top.cell = "";
        top.span = Math.min(20, Math.max(1, Number(attrs.match(/colspan\s*=\s*["']?(\d+)/i)?.[1]) || 1));
      } else if (top.cell !== null) {
        const v = top.cell.replace(/\s+/g, " ").trim();
        top.row?.push(v);
        for (let i = 1; i < top.span; i++) top.row?.push("");
        top.cell = null;
      }
    } else if (/^(p|div|br|li|h[1-6]|tr|section|article|header|footer|blockquote|pre)$/.test(tag)) {
      if (top?.cell !== null && top?.cell !== undefined) top.cell += " ";
      else flush();
    }
  }
  flush();
  return { tables, text: [lines.join("\n"), tablesToText(tables)].filter(Boolean).join("\n\n") };
}

// ── RTF ──────────────────────────────────────────────────────────────────────

const RTF_SKIP = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer", "headerl", "headerr", "footerl", "footerr", "object", "themedata", "datastore", "latentstyles", "listtable", "listoverridetable", "rsidtbl", "generator", "xmlnstbl", "mmathPr", "filetbl", "revtbl", "fldinst", "shp", "nonshppict", "xe", "tc", "bkmkstart", "bkmkend"]);

/** RTF → tables (\cell / \row) and text. */
export function readRtf(rtf: string): ReadResult {
  const tables: Table[] = [];
  const lines: string[] = [];
  let rows: string[][] = [];
  let row: string[] = [];
  let para = "";
  let skipDepth = 0;
  let depth = 0;
  let uc = 1;
  let skipChars = 0;
  const groupSkip: boolean[] = [];
  const endTable = () => {
    if (rows.length) tables.push({ name: `Table ${tables.length + 1}`, rows });
    rows = [];
  };
  const emit = (s: string) => {
    if (skipDepth) return;
    if (skipChars > 0) {
      const n = Math.min(skipChars, s.length);
      skipChars -= n;
      s = s.slice(n);
    }
    para += s;
  };
  const re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)|[\r\n]+/gi;
  let pendingDest = false;
  for (const m of rtf.matchAll(re)) {
    const [, word, num, hex, sym, brace, text] = m;
    if (brace === "{") {
      depth++;
      groupSkip.push(skipDepth > 0);
      pendingDest = true;
      continue;
    }
    if (brace === "}") {
      depth--;
      const wasSkipping = groupSkip.pop();
      if (skipDepth && !wasSkipping) skipDepth = 0;
      pendingDest = false;
      continue;
    }
    if (sym === "*") {
      if (pendingDest) skipDepth = depth;
      continue;
    }
    if (word) {
      const first = pendingDest;
      pendingDest = false;
      if (first && RTF_SKIP.has(word)) {
        skipDepth = depth;
        continue;
      }
      if (skipDepth) continue;
      if (word === "par" || word === "line" || word === "sect" || word === "page") {
        const p = para.replace(/\s+/g, " ").trim();
        para = "";
        if (word === "line") {
          para = p + " ";
          continue;
        }
        if (p) {
          endTable();
          lines.push(p);
        }
      } else if (word === "cell") {
        row.push(para.replace(/\s+/g, " ").trim());
        para = "";
      } else if (word === "row") {
        if (row.length) rows.push(row);
        row = [];
        para = "";
      } else if (word === "tab") emit("\t");
      else if (word === "uc") uc = Number(num) || 0;
      else if (word === "u") {
        let code = Number(num);
        if (code < 0) code += 65536;
        emit(String.fromCharCode(code));
        skipChars = uc;
      } else if (word === "emdash") emit("—");
      else if (word === "endash") emit("–");
      else if (word === "lquote" || word === "rquote") emit("'");
      else if (word === "ldblquote" || word === "rdblquote") emit('"');
      continue;
    }
    pendingDest = false;
    if (hex) emit(new TextDecoder("windows-1252").decode(new Uint8Array([parseInt(hex, 16)])));
    else if (sym === "~") emit(" ");
    else if (sym === "\\" || sym === "{" || sym === "}") emit(sym);
    else if (text) emit(text);
  }
  const last = para.replace(/\s+/g, " ").trim();
  endTable();
  if (last) lines.push(last);
  return { tables, text: [lines.join("\n"), tablesToText(tables)].filter(Boolean).join("\n\n") };
}

// ── CSV / TSV / plain text ───────────────────────────────────────────────────

/** CSV / TSV text → one table (delimiter detected from the first lines; quoted fields supported). */
export function readCsv(input: string): ReadResult {
  const text = input.replace(/^﻿/, "");
  const sample = text.split(/\r?\n/).slice(0, 8).join("\n");
  const delim = [",", ";", "\t", "|"].map((d) => ({ d, n: sample.split(d).length })).sort((a, b) => b.n - a.n)[0]!.d;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  const tables = [{ name: "CSV", rows }];
  return { tables, text };
}

// ── JSON ─────────────────────────────────────────────────────────────────────

/** JSON → a table from the largest array of objects (keys become headers) or of arrays. */
export function readJson(input: string): ReadResult {
  let data: unknown;
  try {
    data = JSON.parse(input.replace(/^﻿/, ""));
  } catch {
    return { tables: [], text: input };
  }
  const arrays: unknown[][] = [];
  const walk = (v: unknown, d: number) => {
    if (d > 6 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      if (v.length && v.every((x) => x && typeof x === "object")) arrays.push(v);
      v.slice(0, 50).forEach((x) => walk(x, d + 1));
    } else Object.values(v as Record<string, unknown>).forEach((x) => walk(x, d + 1));
  };
  walk(data, 0);
  const best = arrays.sort((a, b) => b.length - a.length)[0];
  const tables: Table[] = [];
  const cellText = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number") ? v.join(" x ") : JSON.stringify(v)) : String(v));
  if (best) {
    if (best.every(Array.isArray)) tables.push({ name: "JSON", rows: (best as unknown[][]).map((r) => r.map(cellText)) });
    else {
      const keys = [...new Set(best.flatMap((o) => Object.keys(o as Record<string, unknown>)))];
      tables.push({ name: "JSON", rows: [keys, ...best.map((o) => keys.map((k) => cellText((o as Record<string, unknown>)[k])))] });
    }
  }
  return { tables, text: tables.length ? tablesToText(tables) : input };
}
