import { revalidatePath } from "next/cache";
import { isId, RULES } from "@/lib/server/accounts/form";
import { isJpeg, isPdf, isPng, removeFile, shortLink, uploadFile } from "@/lib/server/accounts/files";
import { getBill } from "@/lib/server/accounts/store";
import { staffForRoute } from "@/lib/server/staff/access";
import { staffRpc, StaffRuleError } from "@/lib/server/staff/supabase";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };
const MAX_RECEIPT = 5 * 1024 * 1024;
type Params = { params: Promise<{ id: string }> };

/** Opens the receipt through a private link that lasts one minute. */
export async function GET(_req: Request, { params }: Params) {
  const staff = await staffForRoute("accounts:read");
  if (staff instanceof Response) return staff;
  const bill = await getBill((await params).id);
  if (!bill?.receipt_path) return new Response("There is no receipt for this.", { status: 404, headers: NO_STORE });
  return new Response(null, { status: 302, headers: { ...NO_STORE, "Referrer-Policy": "no-referrer", Location: await shortLink(bill.receipt_path) } });
}

const answer = (error: string | null, status = 200) => Response.json(error ? { error } : { done: true }, { status, headers: NO_STORE });

/** Saves a receipt: the file itself as the body. A route and not an action, because actions here take at most 1 MB. */
export async function POST(req: Request, { params }: Params) {
  const staff = await staffForRoute("accounts:write");
  if (staff instanceof Response) return staff;
  // The sign-in cookie already isn't sent from other sites. This is a second check.
  if (!["same-origin", null].includes(req.headers.get("sec-fetch-site"))) return answer("That didn't come from this site.", 403);
  const { id } = await params;
  if (!isId(id)) return answer("That expense doesn't exist.", 404);
  const tooBig = "That file is over 5 MB. Try a smaller one.";
  if (Number(req.headers.get("content-length")) > MAX_RECEIPT) return answer(tooBig, 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_RECEIPT) return answer(tooBig, 413);
  // What the file really is, whatever its name says.
  const kind = isPdf(bytes) ? (["application/pdf", "pdf"] as const) : isJpeg(bytes) ? (["image/jpeg", "jpg"] as const) : isPng(bytes) ? (["image/png", "png"] as const) : null;
  if (!kind) return answer("Choose a PDF, or a JPG or PNG photo.", 415);
  try {
    const bill = await getBill(id);
    if (!bill) return answer("That expense doesn't exist.", 404);
    if (bill.status !== "active") return answer(RULES.BILL_NOT_ACTIVE!, 409);
    const path = `receipts/${id}/${crypto.randomUUID()}.${kind[1]}`;
    await uploadFile(path, bytes, kind[0]);
    try {
      await staffRpc("acc_set_receipt", { p_actor: staff.userId, p_id: id, p_path: path });
    } catch (e) {
      await removeFile(path);
      throw e;
    }
  } catch (e) {
    if (e instanceof StaffRuleError) return answer(RULES[e.code] ?? "That change isn't allowed.", 409);
    console.error("[accounts] receipt not saved", (e as Error).message);
    return answer("That didn't save. Please try again in a moment.", 502);
  }
  revalidatePath("/admin/accounts", "layout");
  return answer(null);
}
