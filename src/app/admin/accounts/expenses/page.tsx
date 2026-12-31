import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { BillList } from "@/components/accounts/expense-parts";
import { PageHead, Pager, PeriodPicker, pill, select } from "@/components/accounts/parts";
import { CATEGORIES, type Category } from "@/lib/accounts/expenses";
import { formatMoney } from "@/lib/accounts/money";
import { periodQuery, readPeriod } from "@/lib/accounts/periods";
import { BILL_FILTERS, getSummary, listBills, type BillFilter } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: { absolute: "Expenses | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const LABEL: Record<BillFilter, string> = { unpaid: "To pay", overdue: "Overdue", paid: "Paid", cancelled: "Cancelled" };
const FILTERS = Object.keys(BILL_FILTERS) as BillFilter[];

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const sp = await searchParams;
  const q = sp.q ?? "";
  const filter = FILTERS.find((f) => f === sp.status);
  const category = (Object.keys(CATEGORIES) as Category[]).find((c) => c === sp.category);
  const period = sp.fy ? readPeriod(sp) : null;
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const plain = !q && !filter && !category;
  const [{ rows, more }, sums] = await Promise.all([listBills({ filter, category, period, q, page }), period && plain ? getSummary(period) : null]);
  const base = "/admin/accounts/expenses";
  const href = (o: { status?: BillFilter; page?: number }) => {
    const s = [o.status && `status=${o.status}`, category && `category=${category}`, period && periodQuery(period), q && `q=${encodeURIComponent(q)}`, o.page && o.page > 1 && `page=${o.page}`].filter(Boolean).join("&");
    return s ? `${base}?${s}` : base;
  };
  return (
    <>
      <PageHead title="Expenses">
        {can(me.role, "accounts:write") && (
          <ButtonLink href={`${base}/new`} size="sm">
            <Plus aria-hidden className="size-4" /> Add expense
          </ButtonLink>
        )}
        <Link href="/admin/accounts/vendors" className={pill}>Vendors</Link>
      </PageHead>
      <form action={base} role="search" className="mb-3 flex gap-2 sm:max-w-md">
        {Object.entries({ status: filter, category, fy: period?.fy, part: period?.part }).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
        <input type="search" name="q" defaultValue={q} aria-label="Search by vendor, bill number or what it was for" placeholder="Vendor, bill number or item" className="min-h-10 min-w-0 flex-1 rounded-full border border-line-strong bg-white px-4 text-sm text-fg" />
        <button type="submit" className={pill}>Search</button>
      </form>
      <PeriodPicker action={base} period={period} any keep={{ status: filter, q: q || undefined }}>
        <select key={category} name="category" aria-label="Category" defaultValue={category ?? ""} className={select}>
          <option value="">Every category</option>
          {Object.entries(CATEGORIES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </PeriodPicker>
      <nav aria-label="Filter expenses" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...FILTERS].map((f) => (
          <Link key={f ?? "all"} href={href({ status: f })} aria-current={filter === f ? "page" : undefined} className={cn("rounded-full border px-3.5 py-2 text-sm", filter === f ? "border-electric bg-electric text-white" : "border-line-strong bg-white text-body hover:border-electric")}>
            {f ? LABEL[f] : "All"}
          </Link>
        ))}
      </nav>
      {period && sums && (
        <p className="mb-4 text-sm text-body">
          {period.label}: <strong className="tabular-nums text-fg">{formatMoney(sums.expenses)}</strong> with GST, by bill date. Cancelled ones are not counted. <Link href={`/admin/accounts/reports/expenses?${periodQuery(period)}`} className="text-accent hover:underline">See the report</Link>.
        </p>
      )}
      <BillList rows={rows} empty={plain && !period ? "No expenses yet." : "Nothing matches."} />
      <Pager page={page} more={more} href={(p) => href({ status: filter, page: p })} />
    </>
  );
}
