import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/admin/ui";
import { fmtIst } from "@/components/admin/format";
import { ReverseForm } from "@/components/accounts/MoneyForms";
import { Fact, PageHead, pill } from "@/components/accounts/parts";
import { formatMoney } from "@/lib/accounts/money";
import { docHref, fmtDate, METHODS } from "@/lib/accounts/types";
import { getPayment, partsOfPayment } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Payment | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff("accounts:read");
  const payment = await getPayment((await params).id);
  if (!payment) notFound();
  const parts = await partsOfPayment(payment);
  const write = can(me.role, "accounts:write");
  const refund = payment.kind === "refund";
  const active = payment.status === "active";
  const money = (n: number) => formatMoney(n, payment.currency);
  return (
    <>
      <PageHead title={`${refund ? "Refund to" : "Payment from"} ${payment.name}`} back={{ href: "/admin/accounts/payments", label: "Payments" }}>
        {!active && <span className="rounded-full bg-danger/10 px-2.5 py-0.5 text-xs font-semibold text-[#a8232a]">Reversed</span>}
      </PageHead>
      <div className="grid items-start grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label={refund ? "Amount refunded" : "Money received"}>
                <span className="font-display text-xl font-semibold tabular-nums">{money(payment.amount)}</span>
              </Fact>
              {payment.tds > 0 && <Fact label="TDS deducted">{money(payment.tds)}</Fact>}
              {payment.unused > 0 && <Fact label="Unused credit">{money(payment.unused)}</Fact>}
              <Fact label="Date">{fmtDate(payment.paid_on)}</Fact>
              <Fact label="How">{METHODS[payment.method]}</Fact>
              <Fact label="Reference">{payment.reference ?? "None"}</Fact>
              {payment.currency !== "INR" && <Fact label="Rupees on the bank statement">{formatMoney(payment.bank_inr)}</Fact>}
              {payment.currency !== "INR" && <Fact label="Bank charge">{formatMoney(payment.charge_inr)}</Fact>}
              <Fact label="Client">
                <Link href={`/admin/accounts/clients/${payment.client_id}`} className="text-accent hover:underline">{payment.name}</Link>
              </Fact>
              {payment.notes && <Fact label="Private note">{payment.notes}</Fact>}
            </dl>
          </Card>
          <Card title={refund ? "Taken from this credit" : active ? "Where it went" : "Where it went, before it was reversed"}>
            {parts.length === 0 && <p className="text-sm text-body">{refund || !active ? "Nothing." : "Not on any invoice yet. All of it is the client's credit."}</p>}
            <ul className="divide-y divide-line text-sm">
              {parts.map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
                  {refund ? (
                    p.credit ? <Link href={docHref(p.credit)} className="text-accent hover:underline">Credit note {p.credit.number}</Link>
                    : <Link href={`/admin/accounts/payments/${p.payment!.id}`} className="text-accent hover:underline">Payment of {fmtDate(p.payment!.paid_on)}</Link>
                  ) : p.invoice ? <Link href={docHref(p.invoice)} className="text-accent hover:underline">Invoice {p.invoice.number}</Link>
                  : <Link href={`/admin/accounts/payments/${p.refund!.id}`} className="text-accent hover:underline">Refunded on {fmtDate(p.refund!.paid_on)}</Link>}
                  <span className="tabular-nums text-fg">
                    {money(p.amount)}
                    {p.tds > 0 && <span className="text-muted"> + {money(p.tds)} TDS</span>}
                  </span>
                </li>
              ))}
            </ul>
            {!refund && payment.unused > 0 && parts.length > 0 && <p className="mt-3 border-t border-line pt-3 text-sm text-body">{money(payment.unused)} is still the client&apos;s credit.</p>}
            {write && !refund && payment.unused > 0 && <Link href={`/admin/accounts/payments/refund?client=${payment.client_id}&currency=${payment.currency}`} className={`${pill} mt-4`}>Record a refund</Link>}
          </Card>
          {write && active && <ReverseForm id={payment.id} noun={refund ? "refund" : "payment"} />}
        </div>
        <Card title="History">
          <ul className="space-y-3 text-sm">
            <li>
              <p className="break-words text-fg">Entered by {payment.created_by_name ?? "someone"}</p>
              <p className="text-xs text-muted">{fmtIst(payment.created_at)}</p>
            </li>
            {payment.reversed_at && (
              <li>
                <p className="break-words text-fg">Reversed by {payment.reversed_by_name ?? "someone"}: {payment.reverse_reason}</p>
                <p className="text-xs text-muted">{fmtIst(payment.reversed_at)}</p>
              </li>
            )}
          </ul>
        </Card>
      </div>
    </>
  );
}
