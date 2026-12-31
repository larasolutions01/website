import { adminForRoute } from "@/lib/server/staff/access";
import { filterMembers, isMemberFilter, loadMembers, membersToCsv } from "@/lib/server/members";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /admin/members.csv[?q=&filter=] — LARA AI members as CSV (admin only). */
export async function GET(request: Request) {
  const refused = await adminForRoute();
  if (refused) return refused;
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
