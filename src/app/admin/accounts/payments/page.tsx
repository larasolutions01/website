import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { PageHead, Pager, PaymentList, PeriodPicker, pill } from "@/components/accounts/parts";
import { formatMoney } from "@/lib/accounts/money";
import { periodQuery, readPeriod } from "@/lib/accounts/periods";
import { docHref, fmtDate } from "@/lib/accounts/types";
import { getSummary, listPayments, PAYMENT_FILTERS, unusedCreditNotes, type PaymentFilter } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: { absolute: "Payments | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const LABEL: Record<PaymentFilter, string> = { received: "Received", tds: "With TDS", refund: "Refunds", credit: "Unused credit", reversed: "Reversed" };
const FILTERS = Object.keys(PAYMENT_FILTERS) as PaymentFilter[];

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const sp = await searchParams;
  const q = sp.q ?? "";
  const filter = FILTERS.find((f) => f === sp.status);
  const period = sp.fy ? readPeriod(sp) : null;
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const [{ rows, more }, sums, notes] = await Promise.all([listPayments({ filter, period, q, page }), period ? getSummary(period) : null, filter === "credit" && !q && !period && page === 1 ? unusedCreditNotes() : []]);
  const base = "/admin/accounts/payments";
  const href = (o: { status?: PaymentFilter; page?: number }) => {
    const s = [o.status && `status=${o.status}`, period && periodQuery(period), q && `q=${encodeURIComponent(q)}`, o.page && o.page > 1 && `page=${o.page}`].filter(Boolean).join("&");
    return s ? `${base}?${s}` : base;
  };
  return (
    <>
      <PageHead title="Payments">
        {can(me.role, "accounts:write") && (
          <>
            <ButtonLink href={`${base}/new`} size="sm">
              <Plus aria-hidden className="size-4" /> Record payment
            </ButtonLink>
            <Link href={`${base}/refund`} className={pill}>Record refund</Link>
          </>
        )}
      </PageHead>
      <form action={base} role="search" className="mb-3 flex gap-2 sm:max-w-md">
        {filter && <input type="hidden" name="status" value={filter} />}
        {period && <input type="hidden" name="fy" value={period.fy} />}
        {period && <input type="hidden" name="part" value={period.part} />}
        <input type="search" name="q" defaultValue={q} aria-label="Search by client, reference or invoice" placeholder="Client, reference or invoice" className="min-h-10 min-w-0 flex-1 rounded-full border border-line-strong bg-white px-4 text-sm text-fg" />
        <button type="submit" className={pill}>Search</button>
      </form>
      <PeriodPicker action={base} period={period} any keep={{ status: filter, q: q || undefined }} />
      <nav aria-label="Filter payments" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...FILTERS].map((f) => (
          <Link key={f ?? "all"} href={href({ status: f })} aria-current={filter === f ? "page" : undefined} className={cn("rounded-full border px-3.5 py-2 text-sm", filter === f ? "border-electric bg-electric text-white" : "border-line-strong bg-white text-body hover:border-electric")}>
            {f ? LABEL[f] : "All"}
          </Link>
        ))}
      </nav>
      {period && sums && !q && (
        <p className="mb-4 text-sm text-body">
          {period.label}: <strong className="tabular-nums text-fg">{formatMoney(sums.received)}</strong> received, <strong className="tabular-nums text-fg">{formatMoney(sums.tds)}</strong> TDS, <strong className="tabular-nums text-fg">{formatMoney(sums.refunded)}</strong> refunded. Reversed ones are not counted. <Link href={`/admin/accounts/expenses/paid?${periodQuery(period)}`} className="text-accent hover:underline">Bills paid: {formatMoney(sums.bills_paid)}</Link>.
        </p>
      )}
      {notes.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-3 font-display text-xl font-semibold text-fg">From credit notes</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {notes.map(({ doc, unused }) => (
              <li key={doc.id}>
                <Link href={docHref(doc)} className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-section-tint sm:px-5">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-fg">{doc.name}</span>
                    <span className="block text-xs text-muted">{doc.number} · {fmtDate(doc.issue_date)}</span>
                  </span>
                  <span className="text-right font-semibold tabular-nums text-fg">
                    {formatMoney(unused, doc.currency)}
                    <span className="block text-xs font-normal text-muted">unused</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <h2 className="mb-3 mt-6 font-display text-xl font-semibold text-fg">From payments</h2>
        </section>
      )}
      <PaymentList rows={rows} empty={q || filter || period ? "Nothing matches." : "No payments yet."} />
      <Pager page={page} more={more} href={(p) => href({ status: filter, page: p })} />
    </>
  );
}
