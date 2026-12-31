/** Makes a document's PDF in this browser. Loaded only when a PDF is needed. */
import { pdfFileName, renderDocument } from "@/lib/accounts/pdf";
import type { Doc } from "@/lib/accounts/types";

async function dataUrl(url: string, type: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} responded ${res.status}`);
  const blob = new Blob([await res.arrayBuffer()], { type });
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
const font = async (name: string) => (await dataUrl(`/fonts/noto-sans-${name}.ttf`, "font/ttf")).split(",")[1]!;

export async function makePdf(doc: Doc) {
  const logo = doc.company_snapshot?.logo_path;
  const [{ jsPDF }, regular, bold, logoDataUrl] = await Promise.all([import("jspdf"), font("regular"), font("bold"), logo ? dataUrl(`/admin/accounts/logo?p=${encodeURIComponent(logo)}`, "image/png") : undefined]);
  return { blob: renderDocument(jsPDF, doc, { fonts: { regular, bold }, logoDataUrl }).output("blob"), name: pdfFileName(doc) };
}
