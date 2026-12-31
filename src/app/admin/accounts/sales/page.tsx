import type { Metadata } from "next";
import { DocList, PageHead, Pager, PeriodPicker } from "@/components/accounts/parts";
import { formatMoney } from "@/lib/accounts/money";
import { periodQuery, readPeriod } from "@/lib/accounts/periods";
import { getSummary, listSales } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Invoiced | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** The list behind "Invoiced" and "GST on invoices" on the overview. */
export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("accounts:read");
  const sp = await searchParams;
  const period = readPeriod(sp);
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const [{ rows, more }, sums] = await Promise.all([listSales(period, page), getSummary(period)]);
  const base = "/admin/accounts/sales";
  const totals: [string, number][] = [["Invoices", sums.invoiced + sums.credited], ["Less credit notes", -sums.credited], ["Invoiced", sums.invoiced], ["GST in that", sums.gst]];
  return (
    <>
      <PageHead title="Invoiced" back={{ href: `/admin/accounts?${periodQuery(period)}`, label: "Overview" }} />
      <PeriodPicker action={base} period={period} />
      <p className="mb-3 text-sm text-muted">{period.label}. Issued invoices and credit notes, by date. Cancelled ones are left out. Totals are in rupees.</p>
      <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-3 rounded-2xl border border-line bg-white p-5 lg:grid-cols-4">
        {totals.map(([k, n]) => (
          <div key={k}>
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="font-semibold tabular-nums text-fg">{n < 0 ? `−${formatMoney(-n)}` : formatMoney(n)}</dd>
          </div>
        ))}
      </dl>
      <DocList rows={rows} empty="Nothing was issued in this period." showKind />
      <Pager page={page} more={more} href={(p) => `${base}?${periodQuery(period)}&page=${p}`} />
    </>
  );
}
