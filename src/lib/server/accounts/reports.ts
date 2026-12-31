/** Reads what each report needs and hands it to src/lib/accounts/reports.ts, which works out every figure (server-only; callers check the role first). */
import { agingReport, expensesReport, gstReport, profitReport, salesReport, type BillFact, type DueInvoice, type Report, type ReportName, type SaleDoc } from "@/lib/accounts/reports";
import type { Period } from "@/lib/accounts/periods";
import { todayIst } from "@/lib/accounts/types";
import { allRows, getSettings } from "./store";

type Dates = Pick<Period, "from" | "to">;
const within = (column: string, p: Dates) => `(${column}.gte.${p.from},${column}.lte.${p.to})`;

const sales = (p: Dates) =>
  allRows<SaleDoc>("acc_documents", {
    select: "id,kind,number,issue_date,currency,fx_micro,tax_mode,place_of_supply,lines,cgst,sgst,igst,total,total_inr,against_number,client:client_snapshot", status: "eq.issued", kind: "in.(invoice,credit_note)", and: within("issue_date", p), order: "issue_date.asc,number.asc,id.asc",
  });
const bills = (p: Dates) =>
  allRows<BillFact>("acc_bill_rows", {
    select: "id,vendor,vendor_gstin,category,bill_number,bill_date,due_date,description,currency,amount,cgst,sgst,igst,total,total_inr,claim,reverse_charge,paid,balance,state", status: "eq.active", and: within("bill_date", p), order: "bill_date.asc,created_at.asc,id.asc",
  });
const bankCharges = async (p: Dates) => (await allRows<{ charge_inr: number }>("acc_payments", { select: "charge_inr", status: "eq.active", charge_inr: "gt.0", and: within("paid_on", p), order: "id.asc" })).reduce((n, r) => n + r.charge_inr, 0);

export async function loadReport(name: ReportName, period: Dates): Promise<Report> {
  switch (name) {
    case "overdue":
      return agingReport(await allRows<DueInvoice>("acc_document_rows", { select: "id,number,issue_date,due_date,client_id,name,currency,balance,balance_inr", balance: "gt.0", order: "due_date.asc,id.asc" }), todayIst());
    case "sales":
      return salesReport(await sales(period));
    case "expenses":
      return expensesReport(await bills(period));
    case "gst": {
      const [docs, spent, settings] = await Promise.all([sales(period), bills(period), getSettings()]);
      return gstReport(docs, spent, settings.gst_registered === true);
    }
    case "profit":
      return profitReport(...(await Promise.all([sales(period), bills(period), bankCharges(period)])));
  }
}
