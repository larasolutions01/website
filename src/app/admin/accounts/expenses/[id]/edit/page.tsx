import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BillForm } from "@/components/accounts/ExpenseForms";
import { PageHead } from "@/components/accounts/parts";
import { plainAmount } from "@/lib/accounts/money";
import { todayIst } from "@/lib/accounts/types";
import { getBill, getSettings, vendorChoices } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Edit expense | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const typed = (n: number) => (n ? plainAmount(n) : "");

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff("accounts:write");
  const [bill, settings, choices] = await Promise.all([getBill((await params).id), getSettings(), vendorChoices()]);
  if (!bill) notFound();
  const back = `/admin/accounts/expenses/${bill.id}`;
  if (bill.status !== "active" || bill.paid > 0) redirect(back);
  const vendors = !bill.vendor_id || choices.some((v) => v.id === bill.vendor_id) ? choices : [{ id: bill.vendor_id, name: bill.vendor!, gstin: bill.vendor_gstin }, ...choices]; // archived since
  const start = {
    vendor_id: bill.vendor_id ?? "", category: bill.category, bill_number: bill.bill_number ?? "", bill_date: bill.bill_date, due_date: bill.due_date, description: bill.description, currency: bill.currency, amount: plainAmount(bill.amount),
    cgst: typed(bill.cgst), sgst: typed(bill.sgst), igst: typed(bill.igst), total_inr: bill.currency === "INR" ? "" : plainAmount(bill.total_inr), claim: bill.claim, reverse_charge: bill.reverse_charge, notes: bill.notes ?? "", paid: false, paid_on: "", method: "", reference: "",
  };
  return (
    <>
      <PageHead title="Edit expense" back={{ href: back, label: "Back without saving" }} />
      <BillForm id={bill.id} version={bill.version} start={start} vendors={vendors} registered={settings.gst_registered === true} today={todayIst()} />
    </>
  );
}
