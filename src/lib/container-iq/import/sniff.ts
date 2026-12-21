/**
 * ContainerIQ import — work out what a file really is from its bytes (magic
 * numbers and container contents), falling back to the extension. Visitors
 * upload whatever they have, often with odd or missing extensions.
 */
import { unzipSync } from "fflate";

export type FileKind =
  | "pdf"
  | "xlsx"
  | "docx"
  | "pptx"
  | "odf" // OpenDocument text / presentation (content.xml)
  | "sheet" // other spreadsheets read by SheetJS: .xls, .xlsb, .ods, .numbers, SpreadsheetML, .fods
  | "doc"
  | "msg"
  | "cfb" // another OLE compound file: identified from its streams
  | "rtf"
  | "html"
  | "json"
  | "eml"
  | "zip"
  | "image"
  | "text"
  | "apple" // Pages / Keynote packages
  | "unsupported";

export const IMAGE_MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", gif: "image/gif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff" };

const ext = (name: string) => name.toLowerCase().split(".").pop() ?? "";
const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));

/** Names of the entries in a zip, without decompressing them. */
export function zipEntries(bytes: Uint8Array): string[] {
  const names: string[] = [];
  try {
    unzipSync(bytes, {
      filter: (f) => {
        names.push(f.name);
        return false;
      },
    });
  } catch {
    /* not a readable zip */
  }
  return names;
}

export function imageMime(bytes: Uint8Array, name = ""): string | null {
  if (starts(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
  if (ascii(bytes, 0, 4) === "GIF8") return "image/gif";
  if (ascii(bytes, 0, 2) === "BM") return "image/bmp";
  if (starts(bytes, [0x49, 0x49, 0x2a, 0x00]) || starts(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return "image/tiff";
  const brand = ascii(bytes, 4, 8);
  if (/^ftyp(heic|heix|hevc|mif1|msf1)/.test(brand)) return brand.includes("mif1") || brand.includes("msf1") ? "image/heif" : "image/heic";
  return IMAGE_MIME[ext(name)] ?? null;
}

export function detectKind(bytes: Uint8Array, name: string): FileKind {
  const e = ext(name);
  if (ascii(bytes, 0, 5) === "%PDF-" || ascii(bytes, 0, 1024).includes("%PDF-")) return "pdf";

  // Zip containers: Office Open XML, OpenDocument, Apple iWork, or a plain archive.
  if (starts(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    const names = zipEntries(bytes);
    const has = (n: string) => names.includes(n);
    if (has("word/document.xml")) return "docx";
    if (has("xl/workbook.xml") || has("xl/workbook.bin")) return names.some((n) => n.endsWith(".bin") && n.startsWith("xl/")) ? "sheet" : "xlsx";
    if (has("ppt/presentation.xml")) return "pptx";
    // OpenDocument text, spreadsheet or presentation: tables and text all live in content.xml.
    if (has("content.xml")) return "odf";
    if (names.some((n) => n.startsWith("Index/") && n.endsWith(".iwa"))) return e === "numbers" ? "sheet" : "apple";
    return "zip";
  }

  // OLE compound files: old Excel, old Word, Outlook messages.
  if (starts(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    if (e === "msg") return "msg";
    if (e === "doc" || e === "dot") return "doc";
    if (e === "xls" || e === "xlt") return "sheet";
    return "cfb"; // decided from the streams inside (see legacy.ts)
  }

  if (imageMime(bytes, "") ) return "image";

  // Text formats
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 4096)).replace(/^﻿/, "").trimStart();
  if (head.startsWith("{\\rtf")) return "rtf";
  if (/^<\?xml/i.test(head) && /urn:schemas-microsoft-com:office:spreadsheet|office:document/i.test(head)) return "sheet";
  if (/^(<!doctype html|<html|<table|<\?xml[^>]*>\s*<html)/i.test(head) || (e === "htm" || e === "html")) return "html";
  if (/^(from|received|return-path|mime-version|subject|to|date|message-id|delivered-to|x-[\w-]+):/im.test(head.split(/\r?\n\r?\n/)[0] ?? "") && /\n(content-type|from|subject):/i.test(head)) return "eml";
  if ((head.startsWith("{") || head.startsWith("[")) && (e === "json" || e === "" || e === "txt")) return "json";
  if (e === "eml") return "eml";
  if (e === "pages" || e === "key") return "apple";
  if (e === "xls" || e === "xlsb" || e === "ods" || e === "numbers" || e === "fods") return "sheet";
  if (e === "ppt") return "unsupported";
  // Anything that decodes as text (CSV, TSV, TXT, XML, logs…) is read as text.
  const sample = bytes.subarray(0, 4096);
  const controls = sample.filter((b) => b < 9 || (b > 13 && b < 32)).length;
  if (controls <= sample.length * 0.02) return "text";
  return "unsupported";
}
