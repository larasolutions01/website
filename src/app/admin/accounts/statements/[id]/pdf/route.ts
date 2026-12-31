import { statementFileName } from "@/lib/accounts/pdf";
import { shortLink } from "@/lib/server/accounts/files";
import { getClient, getSavedStatement } from "@/lib/server/accounts/store";
import { staffForRoute } from "@/lib/server/staff/access";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

/** Opens a saved statement through a private link that lasts one minute. ?download=1 saves it instead. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await staffForRoute("accounts:read");
  if (staff instanceof Response) return staff;
  const statement = await getSavedStatement((await params).id);
  const client = statement && (await getClient(statement.client_id));
  if (!statement || !client) return new Response("There is no saved statement here.", { status: 404, headers: NO_STORE });
  const name = new URL(req.url).searchParams.get("download") === "1" ? statementFileName(client, { from: statement.from_date, to: statement.to_date }) : undefined;
  return new Response(null, { status: 302, headers: { ...NO_STORE, "Referrer-Policy": "no-referrer", Location: await shortLink(statement.path, name) } });
}
