import type { Metadata } from "next";
import Link from "next/link";
import { Empty } from "@/components/accounts/expense-parts";
import { PageHead, Pager, PeriodPicker } from "@/components/accounts/parts";
import { formatMoney } from "@/lib/accounts/money";
import { periodQuery, readPeriod } from "@/lib/accounts/periods";
import { fmtDate, METHODS } from "@/lib/accounts/types";
import { getSummary, listPaidBills } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Bills paid | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** With refunds, the list behind "money out" on the overview: by the day it was paid, not the bill's date. */
export default async function PaidPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("accounts:read");
  const sp = await searchParams;
  const period = readPeriod(sp);
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const [{ rows, more }, sums] = await Promise.all([listPaidBills(period, page), getSummary(period)]);
  const base = "/admin/accounts/expenses/paid";
  return (
    <>
      <PageHead title="Bills paid" back={{ href: "/admin/accounts/expenses", label: "Expenses" }} />
      <PeriodPicker action={base} period={period} />
      <p className="mb-4 text-sm text-body">
        {period.label}: <strong className="tabular-nums text-fg">{formatMoney(sums.bills_paid)}</strong> paid, by payment date. Refunds to clients are under <Link href={`/admin/accounts/payments?status=refund&${periodQuery(period)}`} className="text-accent hover:underline">Payments</Link>: {formatMoney(sums.refunded)}.
      </p>
      {rows.length === 0 ? (
        <Empty>Nothing was paid in this period.</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
          {rows.map((p) => (
            <li key={p.id}>
              <Link href={`/admin/accounts/expenses/${p.bill_id}`} className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-section-tint sm:px-5">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-fg">{p.bill.vendor?.name ?? p.bill.description}</span>
                  <span className="block truncate text-xs text-muted">
                    {fmtDate(p.paid_on)} · {METHODS[p.method]}
                    {p.bill.vendor && ` · ${p.bill.description}`}
                  </span>
                </span>
                <span className="text-right font-semibold tabular-nums text-fg">
                  {formatMoney(p.bank_inr)}
                  {p.bill.currency !== "INR" && <span className="block text-xs font-normal text-muted">{formatMoney(p.amount, p.bill.currency)}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} more={more} href={(p) => `${base}?${periodQuery(period)}&page=${p}`} />
    </>
  );
}
