/**
 * Vendors, expenses and bills, and recurring timetables: their shapes, and what
 * their forms accept. Column names match supabase/migrations/0007_expenses.sql.
 * The person decides whether GST can be claimed; nothing here decides it for them.
 */
import { gstinProblem } from "./gst";
import { reader, str, type Read } from "./input";
import { formatMoney, isCurrency, MAX_AMOUNT, type Currency } from "./money";
import { METHODS, todayIst, type DocFigures, type Method, type State } from "./types";

export const CATEGORIES = {
  software: "Software and hosting", advertising: "Advertising", contractors: "Contractors", salaries: "Salaries", rent: "Rent", travel: "Travel", office: "Office", phone: "Phone and internet",
  professional: "Professional fees", taxes: "Taxes and fees", other: "Other", bank: "Bank charges",
} as const;
export type Category = keyof typeof CATEGORIES;

export interface Vendor {
  id: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state_code: string | null;
  postal_code: string | null;
  country: string;
  gstin: string | null;
  notes: string | null;
  archived: boolean;
  version: number;
}
/** What is typed on a bill, once checked. */
export interface BillInput {
  vendor_id: string | null;
  category: Category;
  bill_number: string | null;
  bill_date: string;
  due_date: string;
  description: string;
  currency: Currency;
  /** Before GST. */
  amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  total_inr: number;
  claim: boolean;
  reverse_charge: boolean;
  notes: string | null;
}
export type BillState = Extract<State, "paid" | "part_paid" | "overdue" | "cancelled"> | "unpaid";
export const BILL_STATES: Record<BillState, string> = { unpaid: "To pay", part_paid: "Part paid", overdue: "Overdue", paid: "Paid", cancelled: "Cancelled" };
/** A bill as listed by acc_bill_rows. */
export interface Bill extends BillInput {
  id: string;
  status: "active" | "cancelled";
  vendor: string | null;
  vendor_gstin: string | null;
  paid: number;
  balance: number;
  balance_inr: number;
  state: BillState;
  receipt_path: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
  version: number;
  created_at: string;
  created_by_name: string | null;
}
export interface BillPaymentInput {
  paid_on: string;
  method: Method;
  reference: string | null;
  notes: string | null;
  amount: number;
  bank_inr: number;
}
export interface BillPayment extends BillPaymentInput {
  id: string;
  bill_id: string;
  status: "active" | "reversed";
  created_at: string;
  created_by_name: string | null;
  reversed_at: string | null;
  reversed_by_name: string | null;
  reverse_reason: string | null;
}

export type VendorInput = Omit<Vendor, "id" | "archived" | "version">;
export function readVendor(get: (key: string) => string): Read<VendorInput> {
  const r = reader(get);
  const country = get("country").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) r.fail("country", "Choose a country.");
  const india = country === "IN";
  const state_code = india ? r.state("state_code") : null;
  const gstin = india ? r.code("gstin", /^[0-9A-Z]{15}$/, "A GSTIN has 15 letters and digits.") : null;
  if (gstin && !r.errors.gstin) {
    const problem = state_code ? gstinProblem(gstin, state_code) : "Choose the state too, so the GSTIN can be checked.";
    if (problem) r.fail("gstin", problem);
  }
  const own = { print: false };
  return r.done({
    name: r.text("name", 200, { required: "Enter the vendor's name.", ...own }) ?? "", contact_name: r.text("contact_name", 200, own), email: r.email("email"), phone: r.text("phone", 40, own), address: r.text("address", 500, { lines: true, ...own }),
    city: r.text("city", 100, own), state_code, postal_code: r.text("postal_code", 12, own), country, gstin, notes: r.text("notes", 2000, { lines: true, ...own }),
  });
}

/** An expense form exactly as typed. */
export interface RawBill {
  vendor_id: string;
  category: string;
  bill_number: string;
  bill_date: string;
  due_date: string;
  description: string;
  currency: string;
  amount: string;
  cgst: string;
  sgst: string;
  igst: string;
  /** Only for other currencies: its value in rupees. */
  total_inr: string;
  claim: boolean;
  reverse_charge: boolean;
  notes: string;
  /** Already paid in full. */
  paid: boolean;
  paid_on: string;
  method: string;
  reference: string;
}

/** Why the GST on a bill can't be marked as claimable yet, or null. Whether it really can be claimed is for the CA. */
export function claimProblem(b: { registered: boolean; vendorGstin: string | null; billNumber: string | null; gst: number }) {
  if (!b.registered) return "Your company isn't registered for GST in Settings, so it can't claim GST.";
  if (!b.gst) return "Enter the GST printed on the bill first.";
  if (!b.vendorGstin) return "To claim GST, choose a vendor that has a GSTIN saved.";
  if (!b.billNumber) return "To claim GST, enter the bill number.";
  return null;
}
const checkMethod = (r: ReturnType<typeof reader>, v: unknown) => {
  if (!Object.hasOwn(METHODS, str(v))) r.fail("method", "Choose how it was paid.");
  return str(v) as Method;
};

/** Something still to be paid needs a vendor. `mayLackVendor` is for changing an expense that was saved without one. */
export function readBill(raw: RawBill, vendor: Pick<Vendor, "id" | "gstin"> | null, registered: boolean, today = todayIst(), mayLackVendor = raw.paid === true): Read<{ bill: BillInput; paid: BillPaymentInput | null }> {
  const r = reader((k) => str(raw[k as keyof RawBill]));
  const paid = raw.paid === true;
  if (raw.vendor_id && !vendor) r.fail("vendor_id", "Choose a vendor from the list.");
  else if (!vendor && !mayLackVendor) r.fail("vendor_id", "Choose who this has to be paid to.");
  if (!Object.hasOwn(CATEGORIES, str(raw.category))) r.fail("category", "Choose a category.");
  const bill_date = r.date("bill_date", today);
  const due_date = str(raw.due_date).trim() ? r.date("due_date") : bill_date;
  if (!r.errors.bill_date && !r.errors.due_date && due_date < bill_date) r.fail("due_date", "The due date is before the bill date.");
  const currency: Currency = isCurrency(raw.currency) ? raw.currency : "INR";
  if (!isCurrency(raw.currency)) r.fail("currency", "Choose a currency.");

  const amount = r.amount("amount", null);
  if (amount === null) r.fail("amount", "Enter the amount, such as 12500.00.");
  const [cgst, sgst, igst] = (["cgst", "sgst", "igst"] as const).map((k) => r.amount(k, 0) ?? 0) as [number, number, number];
  if (currency !== "INR") {
    for (const [k, n] of Object.entries({ cgst, sgst, igst })) if (n) r.fail(k, "GST is only for bills in rupees.");
  } else if (igst && (cgst || sgst)) r.fail("igst", "A bill has either CGST and SGST, or IGST. Check the bill.");
  else if (Math.abs(cgst - sgst) > 100) r.fail("sgst", "CGST and SGST are normally the same. Check the bill.");
  const total = (amount ?? 0) + cgst + sgst + igst;
  if (!total) r.fail("amount", "The total is zero.");
  let total_inr = total;
  if (currency !== "INR") {
    total_inr = r.amount("total_inr", 0) ?? 0;
    if (!total_inr) r.fail("total_inr", "Enter its value in rupees.");
  }
  if (total > MAX_AMOUNT) r.fail("amount", "The total is more than ₹1,000 crore. Please check the amounts.");

  const bill_number = r.text("bill_number", 50, { print: false });
  const claim = raw.claim === true;
  const problem = claim ? claimProblem({ registered, vendorGstin: vendor?.gstin ?? null, billNumber: bill_number, gst: cgst + sgst + igst }) : null;
  if (problem) r.fail("claim", problem);
  const bill: BillInput = {
    vendor_id: vendor?.id ?? null, category: raw.category as Category, bill_number, bill_date, due_date, description: r.text("description", 500, { required: "Say what it was for.", print: false }) ?? "",
    currency, amount: amount ?? 0, cgst, sgst, igst, total, total_inr, claim, reverse_charge: raw.reverse_charge === true, notes: r.text("notes", 1000, { lines: true, print: false }),
  };
  if (!paid) return r.done({ bill, paid: null });
  return r.done({ bill, paid: { paid_on: r.date("paid_on", today), method: checkMethod(r, raw.method), reference: r.text("reference", 100, { print: false }), notes: null, amount: total, bank_inr: total_inr } });
}

/** A form for paying a bill, exactly as typed. */
export interface RawBillPayment {
  paid_on: string;
  method: string;
  reference: string;
  notes: string;
  amount: string;
  /** Only for other currencies: rupees that left the bank. */
  bank: string;
}
export function readBillPayment(raw: RawBillPayment, bill: { balance: number; currency: Currency }, today = todayIst()): Read<BillPaymentInput> {
  const r = reader((k) => str(raw[k as keyof RawBillPayment]));
  const amount = r.amount("amount", 0) ?? 0;
  if (!amount) r.fail("amount", "Enter the amount, such as 12500.00.");
  else if (amount > bill.balance) r.fail("amount", `Only ${formatMoney(bill.balance, bill.currency)} is left to pay.`);
  let bank_inr = amount;
  if (bill.currency !== "INR") {
    bank_inr = r.amount("bank", 0) ?? 0;
    if (!bank_inr) r.fail("bank", "Enter the rupees shown on your bank statement.");
  }
  return r.done({ paid_on: r.date("paid_on", today), method: checkMethod(r, raw.method), reference: r.text("reference", 100, { print: false }), notes: r.text("notes", 1000, { lines: true, print: false }), amount, bank_inr });
}

// ── Recurring invoices ─────────────────────────────────────────────────────

export const EVERY = { month: "Every month", quarter: "Every 3 months", year: "Every year" } as const;
export type Every = keyof typeof EVERY;
export interface Schedule {
  every: Every;
  start_on: string;
  end_on: string | null;
}
export type RawSchedule = Record<"every" | "start_on" | "end_on", string>;
export interface Recurring extends DocFigures, Schedule {
  id: string;
  client_id: string;
  next_on: string | null;
  made: number;
  active: boolean;
  problem: string | null;
  due_days: number;
  reference: string | null;
  notes: string | null;
  terms: string | null;
  version: number;
  created_at: string;
  created_by_name: string | null;
}

/** `before` is the saved timetable, if there is one: its own start date may be in the past. */
export function readSchedule(raw: RawSchedule, before: { every: string; start_on: string } | null, today = todayIst()): Read<Schedule> {
  const r = reader((k) => str(raw[k as keyof RawSchedule]));
  if (!Object.hasOwn(EVERY, str(raw.every))) r.fail("every", "Choose how often.");
  const start_on = r.date("start_on");
  const same = before && before.every === raw.every && before.start_on === start_on;
  if (!r.errors.start_on && !r.errors.every && !same && start_on < today) r.fail("start_on", "Choose today or a later date.");
  const end_on = str(raw.end_on).trim() ? r.date("end_on") : null;
  if (end_on && !r.errors.end_on && end_on < start_on) r.fail("end_on", "This is before the first one.");
  return r.done({ every: raw.every as Every, start_on, end_on });
}

/** The first dates of a timetable, for showing on the form. The database works out the real ones the same way (acc_next_on). */
export function scheduleDates({ every, start_on, end_on }: Schedule, count: number) {
  const step = { month: 1, quarter: 3, year: 12 }[every];
  const [y, m, d] = start_on.split("-").map(Number) as [number, number, number];
  return Array.from({ length: count }, (_, i) => {
    const month = m - 1 + i * step;
    const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, month, Math.min(d, last))).toISOString().slice(0, 10);
  }).filter((on) => !end_on || on <= end_on);
}
