import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/admin/ui";
import { fmtIst } from "@/components/admin/format";
import { PageHead, PeriodPicker, select } from "@/components/accounts/parts";
import { StatementActions } from "@/components/accounts/StatementActions";
import { CURRENCIES, formatAmount, formatMoney, isCurrency } from "@/lib/accounts/money";
import type { StatementDoc } from "@/lib/accounts/pdf";
import { statementPeriod } from "@/lib/accounts/periods";
import { fmtDate, rowLabel, todayIst, type StatementRow } from "@/lib/accounts/types";
import { getClient, getSettings, getStatement, listStatementEmails } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Statement of account | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const EMAIL_STATUS = { sent: "Sent", failed: "Not sent", sending: "No answer yet" } as const;
const rowHref = (r: StatementRow) => `/admin/accounts/${r.type === "invoice" ? "invoices" : r.type === "credit_note" ? "credit-notes" : "payments"}/${r.id}`;

export default async function StatementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const sp = await searchParams;
  const client = await getClient((await params).id);
  if (!client) notFound();
  const currency = isCurrency(sp.currency) ? sp.currency : client.currency;
  const period = statementPeriod(sp);
  const [settings, account, emails] = await Promise.all([getSettings(), getStatement(client.id, currency, period), listStatementEmails(client.id)]);
  const amount = (n: number) => (n ? formatAmount(n, currency) : "");
  /** As on the PDF: a minus sign means in the client's favour. */
  const balance = (n: number) => (n < 0 ? `−${formatAmount(-n, currency)}` : formatAmount(n, currency));
  const statement: StatementDoc = { ...account, company: settings, client, currency, from: period.from, to: period.to, made: todayIst() };
  const base = `/admin/accounts/clients/${client.id}`;
  const cell = "py-2.5 pl-4 text-right tabular-nums";
  return (
    <>
      <PageHead title="Statement of account" back={{ href: base, label: client.name }} />
      <PeriodPicker action={`${base}/statement`} period={period}>
        <select key={currency} name="currency" aria-label="Currency" defaultValue={currency} className={select}>
          {Object.keys(CURRENCIES).map((c) => <option key={c}>{c}</option>)}
        </select>
      </PeriodPicker>

      <section aria-label="Statement" className="rounded-2xl border border-line bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-semibold text-fg">{client.name}</p>
            <p className="text-sm text-muted">
              {fmtDate(period.from)} to {fmtDate(period.to)}, in {currency}
            </p>
          </div>
          <StatementActions key={`${period.from}${period.to}${currency}`} statement={statement} client={client.id} fy={period.fy} part={period.part} canSend={can(me.role, "accounts:write")} />
        </div>

        {/* A table on a wide screen, stacked rows on a phone. */}
        <table className="mt-5 hidden w-full text-sm sm:table">
          <thead className="border-b border-line text-xs text-muted">
            <tr>
              <th className="py-2 text-left font-medium">Date</th>
              <th className="py-2 pl-4 text-left font-medium">Details</th>
              <th className="py-2 pl-4 text-right font-medium">Charged</th>
              <th className="py-2 pl-4 text-right font-medium">Paid or credited</th>
              <th className="py-2 pl-4 text-right font-medium">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            <tr>
              <td className="whitespace-nowrap py-2.5 text-muted">{fmtDate(period.from)}</td>
              <td className="py-2.5 pl-4 text-fg">Opening balance</td>
              <td /><td />
              <td className={cell}>{balance(account.opening)}</td>
            </tr>
            {account.rows.map((r) => (
              <tr key={`${r.type}${r.id}`}>
                <td className="whitespace-nowrap py-2.5 text-muted">{fmtDate(r.on)}</td>
                <td className="break-words py-2.5 pl-4"><Link href={rowHref(r)} className="text-accent hover:underline">{rowLabel(r)}</Link></td>
                <td className={cell}>{amount(r.debit)}</td>
                <td className={cell}>{amount(r.credit)}</td>
                <td className={cell}>{balance(r.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-line-strong font-semibold text-fg">
            <tr>
              <td className="whitespace-nowrap py-2.5">{fmtDate(period.to)}</td>
              <td className="py-2.5 pl-4">Closing balance</td>
              <td className={cell}>{amount(account.debit)}</td>
              <td className={cell}>{amount(account.credit)}</td>
              <td className={cell}>{balance(account.closing)}</td>
            </tr>
          </tfoot>
        </table>
        <ul className="mt-5 divide-y divide-line border-y border-line text-sm sm:hidden">
          <li className="flex justify-between gap-4 py-3">
            <span className="text-fg">Opening balance</span>
            <span className="tabular-nums">{balance(account.opening)}</span>
          </li>
          {account.rows.map((r) => (
            <li key={`${r.type}${r.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-3">
              <Link href={rowHref(r)} className="break-words text-accent hover:underline">{rowLabel(r)}</Link>
              <span className="text-right font-medium tabular-nums text-fg">{r.credit ? `−${amount(r.credit)}` : amount(r.debit)}</span>
              <span className="text-xs text-muted">{fmtDate(r.on)}</span>
              <span className="text-right text-xs tabular-nums text-muted">Balance {balance(r.balance)}</span>
            </li>
          ))}
          <li className="flex justify-between gap-4 py-3 font-semibold text-fg">
            <span>Closing balance</span>
            <span className="tabular-nums">{balance(account.closing)}</span>
          </li>
        </ul>
        <p className="mt-4 text-sm text-body">
          {account.closing > 0 ? `${client.name} owes ${formatMoney(account.closing, currency)}.` : account.closing < 0 ? `${client.name} is in credit by ${formatMoney(-account.closing, currency)}.` : "Nothing is owed."}
        </p>
      </section>

      {emails.length > 0 && (
        <Card title="Statements emailed" className="mt-6">
          <ul className="space-y-3 text-sm">
            {emails.map((e) => (
              <li key={e.id}>
                <p className="break-words text-fg">
                  <a href={`/admin/accounts/statements/${e.acc_statements.id}/pdf`} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                    {fmtDate(e.acc_statements.from_date)} to {fmtDate(e.acc_statements.to_date)}
                  </a>{" "}
                  to {e.to_email}: {EMAIL_STATUS[e.status]}
                </p>
                {e.error && <p className="text-xs text-danger">{e.error}</p>}
                <p className="text-xs text-muted">{e.sent_by_name} · {fmtIst(e.created_at)}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
