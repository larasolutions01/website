import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Pencil } from "lucide-react";
import { Card } from "@/components/admin/ui";
import { fmtIst } from "@/components/admin/format";
import { PayBillForm, ReceiptForm, UndoForm } from "@/components/accounts/ExpenseForms";
import { BillPill } from "@/components/accounts/expense-parts";
import { Fact, PageHead, pill } from "@/components/accounts/parts";
import { CATEGORIES } from "@/lib/accounts/expenses";
import { formatMoney } from "@/lib/accounts/money";
import { fmtDate, METHODS, todayIst } from "@/lib/accounts/types";
import { billPayments, getBill } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: { absolute: "Expense | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff("accounts:read");
  const { id } = await params;
  const [bill, payments] = await Promise.all([getBill(id), /^[0-9a-f-]{36}$/i.test(id) ? billPayments(id) : []]);
  if (!bill) notFound();
  const write = can(me.role, "accounts:write") && bill.status === "active";
  const money = (n: number) => formatMoney(n, bill.currency);
  const gst = ([["CGST", bill.cgst], ["SGST", bill.sgst], ["IGST", bill.igst]] as const).filter(([, n]) => n > 0);
  return (
    <>
      <PageHead title={bill.vendor ?? bill.description} back={{ href: "/admin/accounts/expenses", label: "Expenses" }}>
        <BillPill state={bill.state} />
      </PageHead>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label="Total">
                <span className="font-display text-xl font-semibold tabular-nums">{money(bill.total)}</span>
              </Fact>
              {gst.length > 0 && <Fact label="Before GST">{money(bill.amount)}</Fact>}
              {gst.map(([k, n]) => <Fact key={k} label={k}>{money(n)}</Fact>)}
              {bill.currency !== "INR" && <Fact label="Value in rupees">{formatMoney(bill.total_inr)}</Fact>}
              <Fact label="For">{bill.description}</Fact>
              <Fact label="Category">{CATEGORIES[bill.category]}</Fact>
              <Fact label="Vendor">{bill.vendor_id ? <Link href={`/admin/accounts/vendors/${bill.vendor_id}`} className="text-accent hover:underline">{bill.vendor}</Link> : "Not set"}</Fact>
              <Fact label="Bill number">{bill.bill_number ?? "Not set"}</Fact>
              <Fact label="Bill date">{fmtDate(bill.bill_date)}</Fact>
              <Fact label="Due date">{fmtDate(bill.due_date)}</Fact>
              {gst.length > 0 && <Fact label="GST can be claimed">{bill.claim ? "Yes" : "No"}</Fact>}
              {bill.reverse_charge && <Fact label="Reverse charge">May apply. Ask your CA.</Fact>}
              {bill.notes && <Fact label="Private note">{bill.notes}</Fact>}
            </dl>
            {write && (
              <div className="mt-5 border-t border-line pt-4">
                {bill.paid > 0 ? (
                  <p className="text-sm text-muted">To change or cancel this, reverse its payment first.</p>
                ) : (
                  <Link href={`/admin/accounts/expenses/${bill.id}/edit`} className={pill}>
                    <Pencil aria-hidden className="size-4" /> Edit
                  </Link>
                )}
              </div>
            )}
          </Card>

          {(bill.status === "active" || payments.length > 0) && (
            <Card title="Payments">
              {payments.length === 0 ? (
                <p className="text-sm text-body">Not paid yet.</p>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {payments.map((p) => {
                    const gone = p.status === "reversed";
                    return (
                      <li key={p.id} className="py-3 first:pt-0">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <span className="min-w-0 break-words text-fg">
                            {fmtDate(p.paid_on)} · {METHODS[p.method]}
                            {p.reference && ` · ${p.reference}`}
                          </span>
                          <span className={cn("font-semibold tabular-nums", gone ? "text-muted line-through" : "text-fg")}>{money(p.amount)}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted">
                          {bill.currency !== "INR" && `${formatMoney(p.bank_inr)} from the bank · `}
                          Entered by {p.created_by_name ?? "someone"}, {fmtIst(p.created_at)}
                        </p>
                        {gone && <p className="mt-0.5 break-words text-xs text-[#a8232a]">Reversed by {p.reversed_by_name ?? "someone"}, {fmtIst(p.reversed_at!)}: {p.reverse_reason}</p>}
                        {write && !gone && <UndoForm id={p.id} what="payment" />}
                      </li>
                    );
                  })}
                </ul>
              )}
              {bill.balance > 0 && bill.paid > 0 && <p className="border-t border-line pt-3 text-sm font-semibold text-fg">{money(bill.balance)} left to pay</p>}
            </Card>
          )}
          {write && bill.balance > 0 && (
            <Card title="Record a payment">
              <PayBillForm key={bill.balance} id={crypto.randomUUID()} bill={bill.id} balance={bill.balance} currency={bill.currency} today={todayIst()} />
            </Card>
          )}
          {write && bill.paid === 0 && <UndoForm id={bill.id} what="expense" />}
        </div>
        <div className="space-y-6">
          <Card title="Receipt">
            <div className="space-y-4">
              {bill.receipt_path ? (
                <a href={`/admin/accounts/expenses/${bill.id}/receipt`} target="_blank" rel="noopener noreferrer" className={pill}>
                  <FileText aria-hidden className="size-4" /> Open receipt
                </a>
              ) : (
                <p className="text-sm text-body">Not added.</p>
              )}
              {write && <ReceiptForm bill={bill.id} has={Boolean(bill.receipt_path)} />}
            </div>
          </Card>
          <Card title="History">
            <ul className="space-y-3 text-sm">
              <li>
                <p className="break-words text-fg">Entered by {bill.created_by_name ?? "someone"}</p>
                <p className="text-xs text-muted">{fmtIst(bill.created_at)}</p>
              </li>
              {bill.cancelled_at && (
                <li>
                  <p className="break-words text-fg">Cancelled by {bill.cancelled_by_name ?? "someone"}: {bill.cancel_reason}</p>
                  <p className="text-xs text-muted">{fmtIst(bill.cancelled_at)}</p>
                </li>
              )}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
