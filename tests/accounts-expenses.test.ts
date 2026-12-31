/** What the expense, vendor and recurring forms accept. Everything here is made up. */
import { describe, expect, it } from "vitest";
import { claimProblem, readBill, readBillPayment, readSchedule, readVendor, scheduleDates, type RawBill, type RawBillPayment } from "@/lib/accounts/expenses";

const TODAY = "2026-12-31";
const get = (o: Record<string, string>) => (k: string) => o[k] ?? "";
const GSTIN = "27AAPFU0939F1ZV"; // the public example number, valid check digit
const vendor = { id: "v1", gstin: GSTIN };
const raw = (over: Partial<RawBill> = {}): RawBill => ({
  vendor_id: "v1", category: "software", bill_number: "A-1", bill_date: "2026-12-01", due_date: "2026-12-31", description: "Hosting", currency: "INR", amount: "1,000.00", cgst: "90", sgst: "90.00", igst: "", total_inr: "", claim: false, reverse_charge: false, notes: "",
  paid: false, paid_on: "", method: "", reference: "", ...over,
});
const read = (over: Partial<RawBill> = {}, v: { id: string; gstin: string | null } | null = vendor) => readBill(raw(over), v, true, TODAY);
const errors = (r: { ok: boolean; errors?: Record<string, string> }) => (r.ok ? [] : Object.keys(r.errors!));

describe("a bill", () => {
  it("adds up in whole paise", () => {
    expect(read()).toMatchObject({ ok: true, data: { bill: { amount: 100000, cgst: 9000, sgst: 9000, igst: 0, total: 118000, total_inr: 118000, bill_number: "A-1", claim: false }, paid: null } });
    expect(read({ amount: "0.10", cgst: "", sgst: "", igst: "0.20" })).toMatchObject({ data: { bill: { total: 30 } } });
  });
  it("uses the bill's date when no due date is given", () => {
    expect(read({ due_date: "" })).toMatchObject({ data: { bill: { due_date: "2026-12-01" } } });
  });
  it.each<[string, Partial<RawBill>, string]>([
    ["no amount", { amount: "" }, "amount"], ["a zero total", { amount: "0", cgst: "", sgst: "" }, "amount"], ["words for an amount", { amount: "lots" }, "amount"], ["three decimals", { cgst: "90.001" }, "cgst"],
    ["both kinds of GST", { igst: "180" }, "igst"], ["CGST without SGST", { sgst: "" }, "sgst"], ["CGST and SGST that differ", { sgst: "95" }, "sgst"], ["a future date", { bill_date: "2027-01-01", due_date: "2027-01-02" }, "bill_date"],
    ["a date that doesn't exist", { bill_date: "2026-02-30" }, "bill_date"], ["a due date before the bill", { due_date: "2026-11-30" }, "due_date"], ["no category", { category: "" }, "category"], ["a made-up category", { category: "toString" }, "category"],
    ["no description", { description: " " }, "description"], ["an unknown currency", { currency: "XYZ" }, "currency"],
  ])("refuses %s", (_, over, field) => expect(errors(read(over))).toContain(field));
  it("allows a rupee of rounding between CGST and SGST", () => expect(read({ sgst: "90.50" }).ok).toBe(true));

  it("needs the rupee value of a foreign bill, and no Indian GST on it", () => {
    const usd = { currency: "USD", amount: "100", cgst: "", sgst: "" };
    expect(errors(read(usd))).toEqual(["total_inr"]);
    expect(errors(read({ ...usd, total_inr: "8500", igst: "18" }))).toContain("igst");
    expect(read({ ...usd, total_inr: "8,500.50" })).toMatchObject({ data: { bill: { total: 10000, total_inr: 850050 } } });
  });

  it("only lets GST be claimed with what a claim needs", () => {
    expect(read({ claim: true })).toMatchObject({ data: { bill: { claim: true } } });
    expect(errors(read({ claim: true }, { id: "v1", gstin: null }))).toEqual(["claim"]);
    expect(errors(read({ claim: true, vendor_id: "", paid: true, paid_on: TODAY, method: "upi" }, null))).toEqual(["claim"]);
    expect(errors(read({ claim: true, bill_number: "" }))).toEqual(["claim"]);
    expect(errors(read({ claim: true, cgst: "", sgst: "" }))).toEqual(["claim"]);
    expect(errors(readBill(raw({ claim: true }), vendor, false, TODAY))).toEqual(["claim"]); // we aren't registered
    expect(claimProblem({ registered: true, vendorGstin: GSTIN, billNumber: "1", gst: 1 })).toBeNull();
  });

  it("records one already paid, in full, for exactly the total", () => {
    expect(read({ paid: true, paid_on: "2026-12-05", method: "upi", reference: "UTR1" })).toMatchObject({ data: { paid: { amount: 118000, bank_inr: 118000, paid_on: "2026-12-05", method: "upi", reference: "UTR1" } } });
    expect(read({ paid: true, paid_on: "2026-12-05", method: "card", currency: "USD", amount: "100", cgst: "", sgst: "", total_inr: "8500" })).toMatchObject({ data: { paid: { amount: 10000, bank_inr: 850000 } } });
    expect(errors(read({ paid: true })).sort()).toEqual(["method", "paid_on"]);
    expect(errors(read({ paid: true, paid_on: "2027-01-01", method: "upi" }))).toEqual(["paid_on"]);
  });
  it("needs a vendor for a bill still to be paid", () => {
    expect(errors(read({ vendor_id: "" }, null))).toEqual(["vendor_id"]);
    expect(read({ vendor_id: "", paid: true, paid_on: TODAY, method: "cash" }, null).ok).toBe(true);
  });
});

describe("paying a bill", () => {
  const pay = (over: Partial<RawBillPayment> = {}, bill: Parameters<typeof readBillPayment>[1] = { balance: 118000, currency: "INR" }) => readBillPayment({ paid_on: TODAY, method: "upi", reference: "", notes: "", amount: "1180", bank: "", ...over }, bill, TODAY);
  it("takes part or all of what's left, and no more", () => {
    expect(pay()).toMatchObject({ data: { amount: 118000, bank_inr: 118000 } });
    expect(pay({ amount: "180" })).toMatchObject({ data: { amount: 18000 } });
    for (const amount of ["1180.01", "0", "", "x"]) expect(errors(pay({ amount }))).toEqual(["amount"]);
  });
  it("needs the bank's rupees for a foreign bill", () => {
    const usd = { balance: 10000, currency: "USD" } as const;
    expect(errors(pay({ amount: "100" }, usd))).toEqual(["bank"]);
    expect(pay({ amount: "100", bank: "8600" }, usd)).toMatchObject({ data: { amount: 10000, bank_inr: 860000 } });
  });
});

describe("a vendor", () => {
  it("checks the GSTIN against the state", () => {
    expect(readVendor(get({ name: "Host Co", country: "IN", state_code: "27", gstin: GSTIN }))).toMatchObject({ ok: true, data: { gstin: GSTIN } });
    expect(errors(readVendor(get({ name: "Host Co", country: "IN", state_code: "29", gstin: GSTIN })))).toEqual(["gstin"]);
    expect(errors(readVendor(get({ name: "Host Co", country: "IN", gstin: GSTIN })))).toEqual(["gstin"]);
    expect(readVendor(get({ name: "Cloud Inc", country: "US", gstin: GSTIN, state_code: "27" }))).toMatchObject({ ok: true, data: { gstin: null, state_code: null } });
    expect(errors(readVendor(get({ country: "" }))).sort()).toEqual(["country", "name"]);
  });
});

describe("a recurring timetable", () => {
  const s = (o: Record<string, string>, before: { start_on: string; every: string } | null = null) => readSchedule({ every: "month", start_on: "2027-01-31", end_on: "", ...o } as never, before, TODAY);
  it("starts today or later, and ends after it starts", () => {
    expect(s({})).toMatchObject({ ok: true, data: { every: "month", start_on: "2027-01-31", end_on: null } });
    expect(errors(s({ start_on: "2026-12-30" }))).toEqual(["start_on"]);
    expect(errors(s({ end_on: "2027-01-30" }))).toEqual(["end_on"]);
    expect(errors(s({ every: "week" }))).toEqual(["every"]);
  });
  it("keeps an old start date when the timetable isn't changed", () => {
    const before = { start_on: "2026-06-01", every: "month" };
    expect(s({ start_on: "2026-06-01" }, before).ok).toBe(true);
    expect(errors(s({ start_on: "2026-06-01", every: "year" }, before))).toEqual(["start_on"]);
  });
  it("shows the coming dates, month ends included", () => {
    expect(scheduleDates({ every: "month", start_on: "2027-01-31", end_on: null }, 3)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(scheduleDates({ every: "quarter", start_on: "2026-11-30", end_on: null }, 3)).toEqual(["2026-11-30", "2027-02-28", "2027-05-30"]);
    expect(scheduleDates({ every: "year", start_on: "2028-02-29", end_on: "2029-12-31" }, 3)).toEqual(["2028-02-29", "2029-02-28"]);
  });
});
