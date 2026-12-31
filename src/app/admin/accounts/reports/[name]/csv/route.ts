import { readPeriod } from "@/lib/accounts/periods";
import { csvOf, isReport, REPORTS } from "@/lib/accounts/reports";
import { fmtDate, todayIst } from "@/lib/accounts/types";
import { loadReport } from "@/lib/server/accounts/reports";
import { staffForRoute } from "@/lib/server/staff/access";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

/** The same tables as the report's page, as a spreadsheet file. */
export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const staff = await staffForRoute("accounts:read");
  if (staff instanceof Response) return staff;
  const { name } = await params;
  if (!isReport(name)) return new Response("There is no such report.", { status: 404, headers: NO_STORE });
  const { title, dated } = REPORTS[name];
  const period = readPeriod(Object.fromEntries(new URL(req.url).searchParams));
  const today = todayIst();
  const csv = csvOf(await loadReport(name, period), [title, dated ? `${period.label}: ${fmtDate(period.from)} to ${fmtDate(period.to)}` : `As of ${fmtDate(today)}`]);
  const file = `lara-${name}-${dated ? `${period.from}-to-${period.to}` : today}.csv`;
  return new Response(csv, { headers: { ...NO_STORE, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${file}"`, "X-Content-Type-Options": "nosniff" } });
}
