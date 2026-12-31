import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert, CircleCheck, Plus } from "lucide-react";
import { Card, Note } from "@/components/admin/ui";
import { fmtIst, VIZ } from "@/components/admin/format";
import { ButtonLink } from "@/components/ui/Button";
import { MoneyChart } from "@/components/accounts/MoneyChart";
import { DocList, PageHead, PeriodPicker, pill } from "@/components/accounts/parts";
import { formatMoney } from "@/lib/accounts/money";
import { fyLabel, MONTH_NAMES, periodQuery, readPeriod } from "@/lib/accounts/periods";
import { emailFrom } from "@/lib/server/accounts/email";
import { getBank, getSettings, getSummary, listDocuments, listNotices, recurringDrafts } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";
import { dismissNotice } from "./actions";

export const metadata: Metadata = { title: { absolute: "Accounts | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** One figure. It opens the list behind it. */
function Tile({ label, value, sub, href }: { label: string; value: string; sub?: string; href?: string }) {
  const inside = (
    <>
      <span className="block text-sm text-muted">{label}</span>
      <span className="mt-1 block break-words font-display text-lg font-semibold tabular-nums text-fg sm:text-2xl">{value}</span>
      {sub && <span className="mt-1 block text-xs text-muted">{sub}</span>}
    </>
  );
  const box = "block h-full rounded-2xl border border-line bg-white p-4 sm:p-5";
  return <li>{href ? <Link href={href} className={`${box} hover:border-accent`}>{inside}</Link> : <div className={box}>{inside}</div>}</li>;
}
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export default async function AccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const period = readPeriod(await searchParams);
  const q = periodQuery(period);
  const write = can(me.role, "accounts:write");
  const [settings, bank, sums, latest, drafts, repeats, notices] = await Promise.all([
    getSettings(),
    getBank(),
    getSummary(period),
    listDocuments({ limit: 8 }),
    listDocuments({ filter: "draft", limit: 5 }),
    recurringDrafts(),
    can(me.role, "accounts:bank") ? listNotices(me.userId) : [],
  ]);
  const setup: { label: string; set: boolean; needed: boolean }[] = [
    { label: "Legal name", set: Boolean(settings.legal_name), needed: true },
    { label: "Registered address", set: Boolean(settings.address), needed: true },
    { label: "State", set: Boolean(settings.state_code), needed: true },
    { label: settings.gst_registered === false ? "GST registration" : "GST registration and GSTIN", set: settings.gst_registered === false || Boolean(settings.gst_registered && settings.gstin), needed: true },
    { label: "Bank details", set: Boolean(bank.account_number || bank.upi), needed: false },
    { label: "Logo", set: Boolean(settings.logo_path), needed: false },
    { label: "Saved services with SAC and GST rate", set: settings.services?.length > 0, needed: false },
    { label: "Sending email", set: Boolean(emailFrom()), needed: false },
  ];
  const blocked = setup.some((s) => s.needed && !s.set);

  return (
    <>
      <PageHead title="Accounts">
        {write && (
          <>
            <ButtonLink href="/admin/accounts/invoices/new" size="sm">
              <Plus aria-hidden className="size-4" /> New invoice
            </ButtonLink>
            <Link href="/admin/accounts/payments/new" className={pill}>Record payment</Link>
            <Link href="/admin/accounts/quotes/new" className={pill}>New quote</Link>
            <Link href="/admin/accounts/expenses/new" className={pill}>Add expense</Link>
            <Link href="/admin/accounts/clients/new" className={pill}>New client</Link>
          </>
        )}
      </PageHead>

      {notices.length > 0 && (
        <ul className="mb-6 space-y-3">
          {notices.map((n) => (
            <li key={n.id}>
              <Note tone="warning">
                {n.message} <span className="text-muted">({fmtIst(n.created_at)})</span>
              </Note>
              <form action={dismissNotice} className="mt-1.5">
                <input type="hidden" name="notice" value={n.id} />
                <button type="submit" className="min-h-10 px-1 text-sm font-medium text-accent hover:underline">I&apos;ve seen this</button>
              </form>
            </li>
          ))}
        </ul>
      )}

      {setup.some((s) => !s.set) && (
        <Card title="Set up" subtitle={blocked ? "Documents can't be issued until the items marked needed are filled in." : "Ready to issue. These are still not set."} className="mb-6">
          <ul className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
            {setup.map((s) => (
              <li key={s.label} className="flex items-center gap-2.5">
                {s.set ? <CircleCheck aria-hidden className="size-4 shrink-0 text-success" /> : <CircleAlert aria-hidden className="size-4 shrink-0 text-[#a86a00]" />}
                <span className="text-fg">{s.label}</span>
                <span className="text-muted">{s.set ? "Set" : s.needed ? "Not set (needed)" : "Not set"}</span>
              </li>
            ))}
          </ul>
          <Link href="/admin/accounts/settings" className={`${pill} mt-5`}>{write ? "Open settings" : "See settings"}</Link>
        </Card>
      )}

      <section className="mb-8">
        <h2 className="mb-3 font-display text-xl font-semibold text-fg">Today</h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ul className="grid grid-cols-2 content-start gap-3 sm:gap-4">
            <Tile label="Owed to us" value={formatMoney(sums.outstanding)} sub={count(sums.outstanding_count, "invoice")} href="/admin/accounts/invoices?status=unpaid" />
            <Tile label="Overdue to us" value={formatMoney(sums.overdue)} sub={count(sums.overdue_count, "invoice")} href="/admin/accounts/invoices?status=overdue" />
            <Tile label="Bills to pay" value={formatMoney(sums.bills_due)} sub={sums.bills_overdue_count ? `${count(sums.bills_due_count, "bill")}, ${sums.bills_overdue_count} overdue` : count(sums.bills_due_count, "bill")} href="/admin/accounts/expenses?status=unpaid" />
            {sums.client_credit > 0 && <Tile label="Clients' unused credit" value={formatMoney(sums.client_credit)} sub="Paid or credited, not yet used" href="/admin/accounts/payments?status=credit" />}
          </ul>
          <Card title="Who owes the most">
            {sums.debtors.length === 0 ? (
              <p className="text-sm text-body">Nobody owes anything right now.</p>
            ) : (
              <ol className="space-y-3 text-sm">
                {sums.debtors.map((d) => (
                  <li key={d.client_id}>
                    <Link href={`/admin/accounts/clients/${d.client_id}`} className="group block">
                      <span className="flex items-baseline justify-between gap-4">
                        <span className="min-w-0 truncate text-fg group-hover:text-accent group-hover:underline">{d.name}</span>
                        <span className="font-semibold tabular-nums text-fg">{formatMoney(d.amount)}</span>
                      </span>
                      <span aria-hidden className="mt-1.5 block h-1.5 rounded-full" style={{ background: VIZ.track }}>
                        <span className="block h-1.5 rounded-full" style={{ width: `${Math.max(2, (d.amount / sums.debtors[0]!.amount) * 100)}%`, background: VIZ.bar }} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-display text-xl font-semibold text-fg">{period.label}</h2>
        <PeriodPicker action="/admin/accounts" period={period} />
        <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          <Tile label="Invoiced" value={formatMoney(sums.invoiced)} sub={sums.credited ? `After ${formatMoney(sums.credited)} of credit notes` : "With GST"} href={`/admin/accounts/sales?${q}`} />
          <Tile label="Received" value={formatMoney(sums.received)} sub={sums.refunded ? `${formatMoney(sums.refunded)} refunded` : "Money in the bank"} href={`/admin/accounts/payments?status=received&${q}`} />
          <Tile label="TDS deducted" value={formatMoney(sums.tds)} sub="By clients" href={`/admin/accounts/payments?status=tds&${q}`} />
          <Tile label="GST on invoices" value={formatMoney(sums.gst)} sub="After credit notes" href={`/admin/accounts/sales?${q}`} />
          <Tile label="Expenses" value={formatMoney(sums.expenses)} sub="With GST, by bill date" href={`/admin/accounts/expenses?${q}`} />
        </ul>
        <Card title="Money in and out" subtitle={`Financial year ${fyLabel(period.fy)}, in rupees. Money out is bills paid and refunds.`} className="mt-4">
          <MoneyChart months={sums.months.map((m) => ({ in: m.in, out: m.out, label: MONTH_NAMES[Number(m.month.slice(5)) - 1]!.slice(0, 3), href: `/admin/accounts/payments?fy=${period.fy}&part=m${Number(m.month.slice(5))}` }))} />
        </Card>
      </section>

      {drafts.rows.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 font-display text-xl font-semibold text-fg">Drafts to finish</h2>
          <DocList rows={drafts.rows} empty="" showKind repeats={repeats} />
          {drafts.more && <Link href="/admin/accounts/invoices?status=draft" className={`${pill} mt-3`}>All draft invoices</Link>}
        </section>
      )}
      <section>
        <h2 className="mb-3 font-display text-xl font-semibold text-fg">Latest</h2>
        <DocList rows={latest.rows} empty="Nothing yet. Your quotes and invoices will appear here." showKind repeats={repeats} />
      </section>
    </>
  );
}
