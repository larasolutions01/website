import Link from "next/link";
import { Card } from "@/components/admin/ui";
import { formatMoney } from "@/lib/accounts/money";
import { docHref, fmtDate, KINDS, METHODS, type Doc } from "@/lib/accounts/types";
import type { creditNotes, DocRow, Part } from "@/lib/server/accounts/store";
import { RemoveCreditForm, UseCreditForm } from "./MoneyForms";
import { pill } from "./parts";

/** What has been paid on an issued invoice, and what can be done about the rest. */
export function InvoiceMoney({ row, parts, notes, credit, canCredit, write }: { row: DocRow; parts: Part[]; notes: Awaited<ReturnType<typeof creditNotes>>; credit: number; canCredit: boolean; write: boolean }) {
  const money = (n: number) => formatMoney(n, row.currency);
  const sums: [string, number][] = [["Invoice total", row.total], ["Received", -row.received], ["TDS deducted", -row.tds], ["Credit notes", -row.credited]];
  const drafts = notes.filter((n) => n.status === "draft");
  return (
    <Card title="Payments">
      <dl className="max-w-sm space-y-1.5 text-sm">
        {sums.filter(([, n], i) => i === 0 || n !== 0).map(([k, n]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="text-muted">{k}</dt>
            <dd className="tabular-nums text-fg">{n < 0 ? `−${money(-n)}` : money(n)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 border-t border-line pt-2 text-base font-semibold text-fg">
          <dt>Still due</dt>
          <dd className="tabular-nums">{money(row.balance)}</dd>
        </div>
      </dl>

      {parts.length > 0 && (
        <ul className="mt-5 divide-y divide-line border-y border-line text-sm">
          {parts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
              <span className="min-w-0">
                {p.credit ? (
                  <Link href={docHref(p.credit)} className="text-accent hover:underline">Credit note {p.credit.number}</Link>
                ) : (
                  <Link href={`/admin/accounts/payments/${p.payment!.id}`} className="text-accent hover:underline">{METHODS[p.payment!.method]}, {fmtDate(p.payment!.paid_on)}</Link>
                )}
                {p.payment?.reference && <span className="text-muted"> · {p.payment.reference}</span>}
                {p.applied && <span className="text-muted"> · from unused credit</span>}
              </span>
              <span className="flex items-center gap-3 tabular-nums text-fg">
                <span>
                  {money(p.amount)}
                  {p.tds > 0 && <span className="text-muted"> + {money(p.tds)} TDS</span>}
                </span>
                {write && p.applied && <RemoveCreditForm id={p.id} />}
              </span>
            </li>
          ))}
        </ul>
      )}

      {drafts.length > 0 && (
        <p className="mt-4 text-sm text-body">
          {KINDS.credit_note.one} not issued yet:{" "}
          {drafts.map((n, i) => (
            <span key={n.id}>
              {i > 0 && ", "}
              <Link href={docHref(n)} className="text-accent hover:underline">draft for {money(n.total)}</Link>
            </span>
          ))}
        </p>
      )}

      {write && (row.balance > 0 || canCredit) && (
        <div className="mt-5 flex flex-wrap gap-2">
          {row.balance > 0 && <Link href={`/admin/accounts/payments/new?invoice=${row.id}`} className={pill}>Record payment</Link>}
          {canCredit && <Link href={`/admin/accounts/credit-notes/new?invoice=${row.id}`} className={pill}>Make credit note</Link>}
        </div>
      )}
      {write && credit > 0 && row.balance > 0 && (
        <div className="mt-5 max-w-md">
          <UseCreditForm key={`${credit}-${row.balance}`} invoice={row.id} currency={row.currency} credit={credit} balance={row.balance} />
        </div>
      )}
    </Card>
  );
}

/** Where an issued credit note went: its own invoice, others, refunds, or still unused. */
export function CreditUse({ doc, parts }: { doc: Pick<Doc, "total" | "currency">; parts: Part[] }) {
  const money = (n: number) => formatMoney(n, doc.currency);
  const unused = doc.total - parts.reduce((n, p) => n + p.amount, 0);
  return (
    <Card title="Where it went">
      <ul className="divide-y divide-line text-sm">
        {parts.map((p) => (
          <li key={p.id} className="flex flex-wrap justify-between gap-x-4 py-2.5 first:pt-0">
            {p.invoice ? <Link href={docHref(p.invoice)} className="text-accent hover:underline">Invoice {p.invoice.number}</Link> : <Link href={`/admin/accounts/payments/${p.refund!.id}`} className="text-accent hover:underline">Refunded on {fmtDate(p.refund!.paid_on)}</Link>}
            <span className="tabular-nums text-fg">{money(p.amount)}</span>
          </li>
        ))}
        {unused > 0 && (
          <li className="flex flex-wrap justify-between gap-x-4 py-2.5 first:pt-0 last:pb-0">
            <span className="text-body">Kept as the client&apos;s unused credit</span>
            <span className="tabular-nums text-fg">{money(unused)}</span>
          </li>
        )}
      </ul>
    </Card>
  );
}
