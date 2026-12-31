/** Makes PDFs in this browser. Loaded only when a PDF is needed. */
import { pdfFileName, renderDocument, renderStatement, statementFileName, type StatementDoc } from "@/lib/accounts/pdf";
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

async function tools(logo: string | null | undefined) {
  const [{ jsPDF }, regular, bold, logoDataUrl] = await Promise.all([import("jspdf"), font("regular"), font("bold"), logo ? dataUrl(`/admin/accounts/logo?p=${encodeURIComponent(logo)}`, "image/png") : undefined]);
  return { jsPDF, assets: { fonts: { regular, bold }, logoDataUrl } };
}

export async function makePdf(doc: Doc) {
  const { jsPDF, assets } = await tools(doc.company_snapshot?.logo_path);
  return { blob: renderDocument(jsPDF, doc, assets).output("blob"), name: pdfFileName(doc) };
}
export async function makeStatement(s: StatementDoc) {
  const { jsPDF, assets } = await tools(s.company.logo_path);
  return { blob: renderStatement(jsPDF, s, assets).output("blob"), name: statementFileName(s.client, s) };
}
