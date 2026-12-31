/** The private "accounts" bucket: PDFs, receipts and the logo. Server-only; callers check the role first. */
import { serviceRest } from "@/lib/server/supabase-admin";

function storage() {
  const svc = serviceRest();
  if (!svc) throw new Error("Supabase service access is not configured");
  return { base: `${svc.url}/storage/v1`, auth: { apikey: svc.headers.apikey, Authorization: svc.headers.Authorization } };
}
async function call(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const { base, auth } = storage();
  const res = await fetch(`${base}${path}`, { ...init, headers: { ...auth, ...init.headers }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Supabase storage responded ${res.status}`);
  return res;
}

/** Add a new file. Never replaces one. */
export async function uploadFile(path: string, bytes: Uint8Array<ArrayBuffer>, type: "application/pdf" | "image/png" | "image/jpeg") {
  await call(`/object/accounts/${path}`, { method: "POST", headers: { "Content-Type": type, "x-upsert": "false" }, body: bytes });
}
export const removeFile = (path: string) => call(`/object/accounts/${path}`, { method: "DELETE" });
export const readFile = async (path: string) => new Uint8Array(await (await call(`/object/accounts/${path}`)).arrayBuffer());

/** A link that opens one file for the next minute. */
export async function shortLink(path: string, downloadAs?: string) {
  const res = await call(`/object/sign/accounts/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 60 }) });
  const { signedURL } = (await res.json()) as { signedURL: string };
  return `${storage().base}${signedURL}${downloadAs ? `&download=${encodeURIComponent(downloadAs)}` : ""}`;
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}
const startsWith = (bytes: Uint8Array, magic: number[]) => magic.every((m, i) => bytes[i] === m);
export const isPdf = (b: Uint8Array) => startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d]);
export const isPng = (b: Uint8Array) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const isJpeg = (b: Uint8Array) => startsWith(b, [0xff, 0xd8, 0xff]);
