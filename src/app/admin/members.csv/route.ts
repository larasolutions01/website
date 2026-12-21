import { cookies } from "next/headers";
import { ADMIN_COOKIE, verifySessionToken } from "@/lib/server/admin-auth";
import { filterMembers, isMemberFilter, loadMembers, membersToCsv } from "@/lib/server/members";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /admin/members.csv[?q=&filter=] — LARA AI members as CSV (admin only). */
export async function GET(request: Request) {
  const jar = await cookies();
  if (!(await verifySessionToken(jar.get(ADMIN_COOKIE)?.value))) return new Response("Unauthorized", { status: 401 });
  const sp = new URL(request.url).searchParams;
  const filter = sp.get("filter");
  const { members } = await loadMembers();
  const rows = filterMembers(members, { q: (sp.get("q") ?? "").slice(0, 100), filter: isMemberFilter(filter) ? filter : "all" });
  return new Response(membersToCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="lara-ai-members-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
