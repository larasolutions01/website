/**
 * ContainerIQ import — read an e-mail file (.eml, MIME): its text and HTML
 * bodies, plus attachments (packing lists are often forwarded as attachments),
 * which the caller then reads like any uploaded file.
 */

export interface ParsedEmail {
  texts: string[];
  htmls: string[];
  attachments: { name: string; bytes: Uint8Array }[];
}

const MIME_EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/msword": "doc",
  "text/csv": "csv",
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/zip": "zip",
};

function decodeBytes(bytes: Uint8Array, charset = "utf-8") {
  try {
    return new TextDecoder(charset.toLowerCase().replace(/^(us-ascii|ascii)$/, "utf-8")).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

const latin1Bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

function base64Bytes(s: string) {
  const clean = s.replace(/[^A-Za-z0-9+/=]/g, "");
  try {
    return latin1Bytes(atob(clean));
  } catch {
    return new Uint8Array();
  }
}

function quotedPrintableBytes(s: string) {
  const soft = s.replace(/=\r?\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < soft.length; i++) {
    const ch = soft[i]!;
    if (ch === "=" && /^[0-9A-F]{2}$/i.test(soft.slice(i + 1, i + 3))) {
      out.push(parseInt(soft.slice(i + 1, i + 3), 16));
      i += 2;
    } else out.push(ch.charCodeAt(0) & 0xff);
  }
  return Uint8Array.from(out);
}

/** "=?UTF-8?B?…?=" / "=?ISO-8859-1?Q?…?=" encoded words in headers (e.g. attachment names). */
export function decodeMimeWords(s: string) {
  return s.replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_, cs: string, enc: string, data: string) =>
    decodeBytes(enc.toUpperCase() === "B" ? base64Bytes(data) : quotedPrintableBytes(data.replace(/_/g, " ")), cs),
  );
}

function splitPart(part: string) {
  const at = part.search(/\r?\n\r?\n/);
  const head = (at >= 0 ? part.slice(0, at) : part).replace(/\r?\n[ \t]+/g, " ");
  const body = at >= 0 ? part.slice(at).replace(/^\r?\n\r?\n/, "") : "";
  const headers: Record<string, string> = {};
  for (const line of head.split(/\r?\n/)) {
    const m = line.match(/^([\w-]+)\s*:\s*(.*)$/);
    if (m && headers[m[1]!.toLowerCase()] === undefined) headers[m[1]!.toLowerCase()] = m[2]!;
  }
  return { headers, body };
}

const param = (value: string, name: string) => {
  const m = value.match(new RegExp(`${name}\\*?\\s*=\\s*(?:"([^"]*)"|([^;\\s]*))`, "i"));
  const v = m?.[1] ?? m?.[2] ?? "";
  // RFC 2231: filename*=utf-8''packing%20list.pdf
  const ext = v.match(/^[\w-]+'[\w-]*'(.*)$/);
  if (ext) {
    try {
      return decodeURIComponent(ext[1]!);
    } catch {
      return ext[1]!;
    }
  }
  return decodeMimeWords(v);
};

function walk(part: string, out: ParsedEmail, depth: number) {
  const { headers, body } = splitPart(part);
  const ct = headers["content-type"] ?? "text/plain";
  const mime = ct.split(";")[0]!.trim().toLowerCase();
  const boundary = param(ct, "boundary");
  if (mime.startsWith("multipart/") && boundary && depth < 6) {
    const esc = boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pieces = body.split(new RegExp(`(?:^|\\r?\\n)--${esc}(?:--)?[ \\t]*(?=\\r?\\n|$)`));
    for (const p of pieces.slice(1)) if (p.trim() && p.trim() !== "--") walk(p.replace(/^\r?\n/, ""), out, depth + 1);
    return;
  }
  const enc = (headers["content-transfer-encoding"] ?? "").trim().toLowerCase();
  const bytes = enc === "base64" ? base64Bytes(body) : enc === "quoted-printable" ? quotedPrintableBytes(body) : latin1Bytes(body);
  const disposition = headers["content-disposition"] ?? "";
  const filename = param(disposition, "filename") || param(ct, "name");
  const charset = param(ct, "charset") || "utf-8";
  if (mime === "message/rfc822" && depth < 6) walk(decodeBytes(bytes, charset), out, depth + 1);
  else if (filename || /^attachment/i.test(disposition) || !(mime.startsWith("text/") || mime === "")) {
    if (bytes.length) out.attachments.push({ name: filename || `attachment.${MIME_EXT[mime] ?? "bin"}`, bytes });
  } else if (mime === "text/html") out.htmls.push(decodeBytes(bytes, charset));
  else out.texts.push(decodeBytes(bytes, charset));
}

export function parseEml(raw: string): ParsedEmail {
  const out: ParsedEmail = { texts: [], htmls: [], attachments: [] };
  const subject = decodeMimeWords(splitPart(raw).headers.subject ?? "");
  if (subject) out.texts.push(subject);
  walk(raw, out, 0);
  return out;
}
