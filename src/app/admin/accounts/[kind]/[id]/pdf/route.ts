import { pdfFileName } from "@/lib/accounts/pdf";
import { kindFromSlug } from "@/lib/accounts/types";
import { shortLink } from "@/lib/server/accounts/files";
import { getDocument } from "@/lib/server/accounts/store";
import { staffForRoute } from "@/lib/server/staff/access";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

/** Opens the saved PDF through a private link that lasts one minute. ?download=1 saves it instead. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const staff = await staffForRoute("accounts:read");
  if (staff instanceof Response) return staff;
  const { kind, id } = await params;
  const doc = await getDocument(id);
  const path = doc && (doc.status === "cancelled" ? doc.cancelled_pdf_path : doc.pdf_path);
  if (!doc || doc.kind !== kindFromSlug(kind) || !path) return new Response("There is no saved PDF for this.", { status: 404, headers: NO_STORE });
  const download = new URL(req.url).searchParams.get("download") === "1";
  return new Response(null, { status: 302, headers: { ...NO_STORE, "Referrer-Policy": "no-referrer", Location: await shortLink(path, download ? pdfFileName(doc) : undefined) } });
}
