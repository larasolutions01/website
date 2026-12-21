/**
 * ContainerIQ import — read any uploaded file in the browser and draft cargo
 * rows from it. The real type is detected from the file's bytes (sniff.ts);
 * e-mails, Outlook messages and zip archives are opened and their attachments
 * / files read in turn. Nothing is uploaded here. Photos and scanned PDFs have
 * no text to read, so they're handed back for the optional AI reader.
 */
import { bestDraft, type ImportDraft } from "./extract";
import type { TextItem } from "./pdf-layout";
import { decodeText, type ReadResult, type Table } from "./readers";
import { detectKind, imageMime, type FileKind } from "./sniff";

export const MAX_FILE_MB = 25;
const MAX_PDF_PAGES = 30;
const MAX_INNER_FILES = 15;
const MAX_DEPTH = 2;

export class ImportError extends Error {
  constructor(
    public code: "too_large" | "unsupported" | "unreadable" | "password" | "empty",
    message: string,
  ) {
    super(message);
  }
}

export interface AiFile {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

interface Collected {
  tables: Table[];
  texts: string[];
  aiFiles: AiFile[];
  notes: string[];
  kinds: FileKind[];
}

/** pdf.js text extraction (lazy-loaded; runs in the page, no separate worker file needed). */
async function readPdf(data: Uint8Array): Promise<ReadResult & { hasText: boolean }> {
  const pdfjs = await import("pdfjs-dist");
  // Importing the worker module registers it on globalThis.pdfjsWorker, so pdf.js runs it in this thread.
  await import("pdfjs-dist/build/pdf.worker.min.mjs");
  const task = pdfjs.getDocument({ data: data.slice(), disableFontFace: true, stopAtErrors: false });
  const doc = await task.promise;
  try {
    const items: TextItem[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, MAX_PDF_PAGES); p++) {
      const content = await (await doc.getPage(p)).getTextContent();
      for (const it of content.items) {
        if (!("str" in it) || !it.str) continue;
        const [, , c = 0, d = 0, e = 0, f = 0] = it.transform as number[];
        items.push({ str: it.str, x: e, y: f, w: it.width, h: Math.hypot(c, d) || it.height || 10, page: p });
      }
    }
    const { pdfToTable } = await import("./pdf-layout");
    const { table, text } = pdfToTable(items);
    return { tables: [table], text, hasText: items.some((i) => i.str.trim()) };
  } finally {
    await task.destroy();
  }
}

async function collect(bytes: Uint8Array, name: string, out: Collected, depth: number): Promise<void> {
  const kind = detectKind(bytes, name);
  out.kinds.push(kind);
  const label = depth > 0 ? `${name} › ` : "";
  const add = (r: ReadResult) => {
    out.tables.push(...r.tables.map((t) => ({ ...t, name: label + t.name })));
    if (r.text.trim()) out.texts.push(r.text);
  };
  const inner = async (files: { name: string; bytes: Uint8Array }[]) => {
    if (depth >= MAX_DEPTH) return;
    for (const f of files.slice(0, MAX_INNER_FILES)) {
      try {
        await collect(f.bytes, f.name, out, depth + 1);
      } catch {
        out.notes.push(`${f.name} couldn't be read.`);
      }
    }
  };
  const R = await import("./readers");
  switch (kind) {
    case "pdf": {
      const r = await readPdf(bytes);
      add(r);
      if (!r.hasText) out.aiFiles.push({ name, mimeType: "application/pdf", bytes });
      break;
    }
    case "xlsx":
      add(R.readXlsx(bytes));
      break;
    case "docx":
      add(R.readDocx(bytes));
      break;
    case "pptx":
      add(R.readPptx(bytes));
      break;
    case "odf":
      add(R.readOdf(bytes));
      break;
    case "rtf":
      add(R.readRtf(decodeText(bytes)));
      break;
    case "html":
      add(R.readHtml(decodeText(bytes)));
      break;
    case "json":
      add(R.readJson(decodeText(bytes)));
      break;
    case "text":
      add(R.readCsv(decodeText(bytes)));
      break;
    case "sheet":
    case "doc":
    case "msg":
    case "cfb": {
      const L = await import("./legacy");
      const k = kind === "cfb" ? L.cfbKind(bytes) : kind;
      if (k === "sheet") add(L.readSpreadsheet(bytes));
      else if (k === "doc") add(L.readDoc(bytes));
      else if (k === "msg") {
        const m = L.readMsg(bytes);
        if (m.text.trim()) add(R.readCsv(m.text));
        await inner(m.attachments);
      } else out.notes.push(`${name}: this type of Office file isn't supported — save it as PDF, Excel or Word.`);
      break;
    }
    case "eml": {
      const { parseEml } = await import("./email");
      const e = parseEml(decodeText(bytes));
      for (const t of e.texts) add(R.readCsv(t));
      for (const h of e.htmls) add(R.readHtml(h));
      await inner(e.attachments);
      break;
    }
    case "zip": {
      const { unzipSync } = await import("fflate");
      const files = unzipSync(bytes, { filter: (f) => !f.name.endsWith("/") && !f.name.startsWith("__MACOSX") && !/(^|\/)\./.test(f.name) && f.originalSize < 30 * 1024 * 1024 });
      await inner(Object.entries(files).map(([n, b]) => ({ name: n.split("/").pop() || n, bytes: b })));
      break;
    }
    case "image":
      out.aiFiles.push({ name, mimeType: imageMime(bytes, name) ?? "image/jpeg", bytes });
      break;
    case "apple":
      out.notes.push(`${name}: Apple Pages and Keynote files can't be read here — export it as PDF or Word first.`);
      break;
    default:
      out.notes.push(`${name}: this file type can't be read. Try a PDF, spreadsheet, document, e-mail or photo.`);
  }
}

export interface FileReadOutcome {
  kind: FileKind;
  draft: ImportDraft | null;
  /** Text found in the file (for the optional AI reader). */
  text: string;
  /** Tables found (for matching columns by hand). */
  tables: Table[];
  /** A photo or scanned PDF with no text: only the AI reader can read it. */
  aiFile: AiFile | null;
  notes: string[];
}

export async function readCargoFile(file: File): Promise<FileReadOutcome> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new ImportError("too_large", `That file is over ${MAX_FILE_MB} MB. Please upload a smaller file.`);
  if (!file.size) throw new ImportError("empty", "That file is empty.");
  const out: Collected = { tables: [], texts: [], aiFiles: [], notes: [], kinds: [] };
  try {
    await collect(new Uint8Array(await file.arrayBuffer()), file.name, out, 0);
  } catch (e) {
    const name = (e as Error)?.name ?? "";
    console.error("[container-iq] import read failed", e);
    if (name === "PasswordException" || /password|encrypted/i.test((e as Error)?.message ?? "")) throw new ImportError("password", "This file is password-protected. Remove the password (or save an unprotected copy) and upload it again.");
    throw new ImportError("unreadable", "We couldn't open that file. It may be damaged — try saving it again, or as a PDF.");
  }
  const text = out.texts.join("\n\n");
  const tables = out.tables.filter((t) => t.rows.filter((r) => r.some(Boolean)).length >= 2);
  return { kind: out.kinds[0] ?? "unsupported", draft: bestDraft(out.tables, text), text, tables, aiFile: out.aiFiles[0] ?? null, notes: out.notes };
}
