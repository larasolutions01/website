import type { Metadata } from "next";
import { BillForm } from "@/components/accounts/ExpenseForms";
import { PageHead } from "@/components/accounts/parts";
import { todayIst } from "@/lib/accounts/types";
import { getSettings, vendorChoices } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Add expense | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function NewExpensePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("accounts:write");
  const [settings, vendors, sp] = await Promise.all([getSettings(), vendorChoices(), searchParams]);
  const today = todayIst();
  const vendor_id = vendors.find((v) => v.id === sp.vendor)?.id ?? "";
  const start = { vendor_id, category: "", bill_number: "", bill_date: today, due_date: "", description: "", currency: "INR", amount: "", cgst: "", sgst: "", igst: "", total_inr: "", claim: false, reverse_charge: false, notes: "", paid: false, paid_on: "", method: "", reference: "" };
  return (
    <>
      <PageHead title="Add expense" back={{ href: "/admin/accounts/expenses", label: "Expenses" }} />
      <BillForm id={crypto.randomUUID()} start={start} vendors={vendors} registered={settings.gst_registered === true} today={today} />
    </>
  );
}
