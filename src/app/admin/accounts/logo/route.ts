import { readFile } from "@/lib/server/accounts/files";
import { staffForRoute } from "@/lib/server/staff/access";

export const dynamic = "force-dynamic";

/** A company logo, for the settings page and for drawing PDFs. Older documents keep older logos, so it's asked for by name. */
export async function GET(req: Request) {
  const staff = await staffForRoute("accounts:read");
  if (staff instanceof Response) return staff;
  const path = new URL(req.url).searchParams.get("p") ?? "";
  if (!/^logo\/[0-9a-f-]{36}\.png$/.test(path)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(await readFile(path), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
