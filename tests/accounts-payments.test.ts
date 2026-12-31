/** Credit note figures, periods, and what people type about payments. No database. */
import { describe, expect, it } from "vitest";
import { emailDraft, statementEmail } from "@/lib/accounts/drafts";
import { computeCredit, computeDocument, creditLeft, type LineInput } from "@/lib/accounts/gst";
import { readCredit, readPayment, readRefund, type RawPayment } from "@/lib/accounts/input";
import { creditDeadline, fyOf, readPeriod, statementPeriod } from "@/lib/accounts/periods";
import type { Doc } from "@/lib/accounts/types";

const line = (over: Partial<LineInput> = {}): LineInput => ({ description: "Work", sac: "9983", qtyMilli: 1000, unitPrice: 10_000_000, discount: null, gstBps: 1800, ...over });

describe("credit note figures", () => {
  it("credits a whole invoice to exactly the same figures", () => {
    const inv = computeDocument([line({ qtyMilli: 2500, unitPrice: 850_050, discount: { kind: "percent", bps: 1000 } }), line({ unitPrice: 3333 })], "intra");
    const c = computeCredit(inv.lines, creditLeft(inv.lines, []), inv.lines.map((l) => l.taxable), "intra");
    for (const k of ["taxable", "cgst", "sgst", "igst", "total"] as const) expect(c[k], k).toBe(inv[k]);
    expect(c.lines.map((l) => l.of)).toEqual([0, 1]);
  });
  it.each(["intra", "inter", "none", "export_lut"] as const)("never drifts by a paisa when credited in small parts (%s)", (mode) => {
    const inv = computeDocument([line({ unitPrice: 3333 }), line({ unitPrice: 101, gstBps: 500 })], mode);
    const notes: ReturnType<typeof computeCredit>["lines"][] = [];
    for (const parts of [[1000, 3], [1111, 0], [22, 50], [1200, 48]]) {
      const c = computeCredit(inv.lines, creditLeft(inv.lines, notes), parts, mode);
      expect(c.total).toBe(c.taxable + c.cgst + c.sgst + c.igst);
      expect(c.cgst).toBe(c.sgst);
      notes.push(c.lines);
    }
    const all = notes.flat();
    for (const k of ["taxable", "cgst", "sgst", "igst", "total"] as const) expect(all.reduce((n, l) => n + l[k], 0), k).toBe(inv[k]);
    expect(creditLeft(inv.lines, notes).every((l) => l.taxable === 0 && l.cgst === 0 && l.igst === 0)).toBe(true);
  });
  it("skips lines with nothing credited, and refuses more than is left", () => {
    const inv = computeDocument([line(), line({ description: "Other" })], "inter");
    const c = computeCredit(inv.lines, creditLeft(inv.lines, []), [0, 100], "inter");
    expect(c.lines).toHaveLength(1);
    expect(c.lines[0]).toMatchObject({ of: 1, description: "Other", taxable: 100, igst: 18 });
    expect(() => computeCredit(inv.lines, creditLeft(inv.lines, [c.lines]), [0, 10_000_000], "inter")).toThrow();
  });
});

describe("reading a credit note", () => {
  const inv = computeDocument([line(), line({ unitPrice: 500 })], "intra");
  const invoice = { lines: inv.lines, tax_mode: "intra", currency: "INR", fx_micro: 1_000_000 } as unknown as Doc;
  const left = creditLeft(inv.lines, []);
  it("reads amounts before GST and a reason", () => {
    const r = readCredit({ reason: " Work not done ", notes: "", parts: ["1,000.50", ""] }, invoice, left);
    expect(r).toMatchObject({ ok: true, data: { reason: "Work not done", taxable: 100_050, total: 118_060 } }); // 9% of 1000.50 is 90.045 → 90.05 twice
  });
  it("says what's wrong", () => {
    const bad = (raw: object) => {
      const r = readCredit({ reason: "Reason", notes: "", parts: ["", ""], ...raw }, invoice, left);
      return r.ok ? {} : r.errors;
    };
    expect(bad({ reason: "" }).reason).toBeTruthy();
    expect(bad({}).parts).toBeTruthy();
    expect(bad({ parts: ["abc", ""] })["parts.0"]).toBeTruthy();
    expect(bad({ parts: ["", "5.01"] })["parts.1"]).toContain("₹5.00");
  });
});

describe("periods", () => {
  it("knows the financial year in India's calendar", () => {
    expect(["2026-03-31", "2026-04-01", "2026-12-31", "2027-03-31"].map(fyOf)).toEqual([2025, 2026, 2026, 2026]);
  });
  it("reads a year, quarter or month, and falls back to this financial year", () => {
    const now = "2026-12-31";
    const p = (o: Record<string, string>) => { const { from, to, label } = readPeriod(o, now); return [from, to, label]; };
    expect(p({})).toEqual(["2026-04-01", "2027-03-31", "Financial year 2026–27"]);
    expect(p({ fy: "2025", part: "q4" })).toEqual(["2026-01-01", "2026-03-31", "January to March 2026"]);
    expect(p({ fy: "2026", part: "q3" })).toEqual(["2026-10-01", "2026-12-31", "October to December 2026"]);
    expect(p({ fy: "2023", part: "m2" })).toEqual(["2024-02-01", "2024-02-29", "February 2024"]);
    expect(p({ fy: "2026", part: "m4" })).toEqual(["2026-04-01", "2026-04-30", "April 2026"]);
    expect(p({ fy: "9999", part: "x" })[2]).toBe("Financial year 2026–27");
  });
  it("ends a statement today when the period isn't over", () => {
    expect(statementPeriod({ fy: "2026" }, "2026-12-31")).toMatchObject({ from: "2026-04-01", to: "2026-12-31" });
    expect(statementPeriod({ fy: "2025" }, "2026-12-31").to).toBe("2026-03-31");
  });
  it("gives the last day a credit note can go in a GST return", () => {
    expect([creditDeadline("2026-12-31"), creditDeadline("2027-03-31"), creditDeadline("2027-04-01")]).toEqual(["2027-11-30", "2027-11-30", "2028-11-30"]);
  });
});

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
const open = [{ id: A, number: "20261231-001", balance: 11_800_000 }, { id: B, number: "20261231-002", balance: 5000 }];
const raw = (over: Partial<RawPayment> = {}): RawPayment => ({ paid_on: "2026-12-30", method: "bank_transfer", reference: "UTR 1", notes: "", amount: "1,08,000", bank: "", charge: "", lines: [{ invoice: A, amount: "108000", tds: "10000" }], ...over });
const pay = (over: Partial<RawPayment> = {}, currency: "INR" | "USD" = "INR") => readPayment(raw(over), open, currency, "2026-12-31");
const errors = (r: ReturnType<typeof readPayment>) => (r.ok ? {} : r.errors);

describe("reading a payment", () => {
  it("keeps money and TDS apart", () => {
    expect(pay()).toEqual({ ok: true, data: { currency: "INR", paid_on: "2026-12-30", method: "bank_transfer", reference: "UTR 1", notes: null, amount: 10_800_000, bank_inr: 10_800_000, charge_inr: 0, lines: [{ invoice: A, amount: 10_800_000, tds: 1_000_000 }] } });
  });
  it("leaves out invoices with nothing typed, and allows money with no invoice", () => {
    expect(pay({ lines: [{ invoice: A, amount: "", tds: "" }, { invoice: B, amount: "0", tds: "0.00" }] })).toMatchObject({ ok: true, data: { lines: [] } });
  });
  it("allows TDS on its own", () => {
    expect(pay({ amount: "0", lines: [{ invoice: A, amount: "", tds: "10000" }] })).toMatchObject({ ok: true, data: { amount: 0, lines: [{ amount: 0, tds: 1_000_000 }] } });
  });
  it("says what's wrong", () => {
    expect(errors(pay({ amount: "" })).amount).toBeTruthy();
    expect(errors(pay({ amount: "0", lines: [] })).amount).toBeTruthy();
    expect(errors(pay({ paid_on: "2027-01-01" })).paid_on).toContain("future");
    expect(errors(pay({ paid_on: "2026-02-30" })).paid_on).toBeTruthy();
    expect(errors(pay({ paid_on: "" })).paid_on).toBeTruthy();
    expect(errors(pay({ method: "magic" })).method).toBeTruthy();
    expect(errors(pay({ lines: [{ invoice: A, amount: "abc", tds: "" }] }))[`${A}.amount`]).toBeTruthy();
    expect(errors(pay({ lines: [{ invoice: A, amount: "118000", tds: "0.01" }], amount: "118000" }))[`${A}.amount`]).toContain("₹1,18,000.00");
    expect(errors(pay({ amount: "1000" })).amount).toContain("₹1,08,000.00");
    expect(errors(pay({ lines: [{ invoice: "33333333-3333-4333-8333-333333333333", amount: "1", tds: "" }] })).lines).toBeTruthy();
  });
  it("asks for the rupees that arrived when the payment is in another currency", () => {
    expect(errors(pay({ amount: "50", lines: [{ invoice: B, amount: "50", tds: "" }] }, "USD")).bank).toBeTruthy();
    expect(pay({ amount: "50", bank: "4,200", charge: "50.25", lines: [{ invoice: B, amount: "50", tds: "" }] }, "USD")).toMatchObject({ ok: true, data: { currency: "USD", amount: 5000, bank_inr: 420_000, charge_inr: 5025 } });
    expect(errors(pay({ amount: "50", bank: "4200", lines: [{ invoice: B, amount: "40", tds: "10" }] }, "USD"))[`${B}.tds`]).toBeTruthy();
  });
  it("reads a refund up to the client's unused credit", () => {
    const r = (amount: string) => readRefund({ ...raw(), amount, lines: [] }, 5000, "INR", "2026-12-31");
    expect(r("50")).toMatchObject({ ok: true, data: { amount: 5000, bank_inr: 5000 } });
    expect(errors(r("50.01") as ReturnType<typeof readPayment>).amount).toContain("₹50.00");
    expect(errors(r("0") as ReturnType<typeof readPayment>).amount).toBeTruthy();
  });
});

describe("first draft of an email", () => {
  const d = { kind: "invoice", number: "20261231-001", total: 11_800_000, currency: "INR", due_date: "2027-01-15", company_snapshot: { legal_name: "Made Up Traders" }, client_snapshot: { name: "Example Bakery", contact_name: null } } as unknown as Doc;
  it("mentions what is still due only on a part paid invoice", () => {
    expect(emailDraft(d, 5_000_000).body).toContain("₹50,000.00 is still to be paid");
    expect(emailDraft(d, 11_800_000).body).not.toContain("still to be paid");
    expect(emailDraft(d, 0).body).toContain("has been paid");
  });
  it("names the invoice a credit note is for, with no due date", () => {
    const m = emailDraft({ ...d, kind: "credit_note", number: "CN-20261231-001", against_number: "20261231-001" } as Doc);
    expect(m.subject).toBe("Credit note CN-20261231-001 from Made Up Traders");
    expect(m.body).toContain("against invoice 20261231-001");
    expect(m.body).not.toContain("due on");
  });
  it("introduces a statement with its closing balance", () => {
    const m = statementEmail({ name: "Example Bakery", contact_name: "Someone" }, "Made Up Traders", { from: "2026-04-01", to: "2026-12-31", closing: 118_000, currency: "INR" });
    expect(m.subject).toBe("Statement of account from Made Up Traders");
    expect(m.body).toContain("Hello Someone,");
    expect(m.body).toContain("₹1,180.00");
    expect(m.body).toContain("31 Dec 2026");
    expect(statementEmail({ name: "X", contact_name: null }, "Y", { from: "2026-04-01", to: "2026-12-31", closing: -500, currency: "INR" }).body).toContain("in credit by ₹5.00");
  });
});
