/** The figures in every report and its CSV. All names and amounts are made up. */
import { describe, expect, it } from "vitest";
import { agingReport, cellText, csvOf, expensesReport, gstReport, profitReport, salesReport, spread, type BillFact, type DueInvoice, type SaleDoc, type Table } from "@/lib/accounts/reports";
import { computeDocument, type LineInput, type TaxMode } from "@/lib/accounts/gst";
import { toInr, type Currency } from "@/lib/accounts/money";

let n = 0;
function sale(mode: TaxMode, lines: Partial<LineInput>[], over: { kind?: "invoice" | "credit_note"; currency?: Currency; fx?: number; date?: string; name?: string } = {}): SaleDoc {
  const fx = over.fx ?? 1_000_000;
  const f = computeDocument(lines.map((l) => ({ description: "x", sac: "998314", qtyMilli: 1000, unitPrice: 0, discount: null, gstBps: 1800, ...l })), mode);
  return { id: `d${++n}`, kind: over.kind ?? "invoice", number: `N-${n}`, issue_date: over.date ?? "2026-05-10", currency: over.currency ?? "INR", fx_micro: fx, tax_mode: mode, place_of_supply: "27", ...f, total_inr: toInr(f.total, fx), against_number: null, client: { name: over.name ?? "Client", gstin: null } };
}
const bill = (over: Partial<BillFact> = {}): BillFact => ({
  id: `b${++n}`, vendor: "Vendor", vendor_gstin: null, category: "software", bill_number: null, bill_date: "2026-05-12", due_date: "2026-06-12", description: "x", currency: "INR", amount: 100000, cgst: 9000, sgst: 9000, igst: 0, total: 118000, total_inr: 118000,
  claim: false, reverse_charge: false, paid: 0, balance: 118000, state: "unpaid", ...over,
});
const table = (r: { tables: Table[] }, title: string) => r.tables.find((t) => t.title === title)!;
/** A table's rows as objects, by column key. */
const rows = (t: Table) => t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c.key, r.cells[i]])));
const total = (t: Table) => Object.fromEntries(t.columns.map((c, i) => [c.key, t.total?.[i]]));

describe("sharing an amount out", () => {
  it("always adds back up exactly", () => {
    expect(spread(100, [1, 1, 1])).toEqual([33, 34, 33]);
    expect(spread(118, [100, 18])).toEqual([100, 18]);
    expect(spread(7, [0, 0])).toEqual([7, 0]);
    for (const [t, w] of [[99999, [3, 7, 11, 13]], [1, [5, 5, 5]], [0, [1, 2]]] as [number, number[]][]) expect(spread(t, w).reduce((a, b) => a + b, 0)).toBe(t);
  });
});

describe("overdue by age", () => {
  const due = (due_date: string, balance_inr: number, name = "A"): DueInvoice => ({ id: due_date, number: due_date, issue_date: "2026-01-01", due_date, client_id: name, name, currency: "INR", balance: balance_inr, balance_inr });
  const r = agingReport([due("2026-12-31", 1), due("2026-12-30", 10), due("2026-12-01", 20), due("2026-11-30", 40), due("2026-11-01", 80), due("2026-10-31", 160), due("2026-10-02", 320), due("2026-10-01", 640, "B")], "2026-12-31");
  it("puts each invoice in the right group, edges included", () => {
    expect(rows(table(r, "By age")).map((x) => [x.age, x.count, x.owed])).toEqual([["Not due yet", 1, 1], ["1 to 30 days late", 2, 30], ["31 to 60 days late", 2, 120], ["61 to 90 days late", 2, 480], ["More than 90 days late", 1, 640]]);
    expect(total(table(r, "By age"))).toMatchObject({ count: 8, owed: 1271 });
  });
  it("adds up each client, and lists the latest-paying first", () => {
    expect(rows(table(r, "By client"))[0]).toMatchObject({ client: "B", d91: 640, owed: 640 });
    expect(rows(table(r, "Invoices"))[0]).toMatchObject({ client: "B", late: 91 });
  });
});

describe("sales", () => {
  it("takes credit notes off, in rupees", () => {
    const r = salesReport([sale("intra", [{ unitPrice: 1_000_000 }]), sale("intra", [{ unitPrice: 200_000 }], { kind: "credit_note" }), sale("export_lut", [{ unitPrice: 100_00 }], { currency: "USD", fx: 85_123_456, date: "2026-06-01" })]);
    expect(total(table(r, "Invoices and credit notes"))).toMatchObject({ taxable: 800_000 + 851_235, cgst: 72_000, sgst: 72_000, igst: 0, total: 944_000 + 851_235 });
    expect(rows(table(r, "By month")).map((x) => [x.month, x.total])).toEqual([["May 2026", 944_000], ["June 2026", 851_235]]);
  });
  it("keeps taxable plus GST equal to the total after a foreign rate is rounded", () => {
    const d = sale("inter", [{ unitPrice: 333 }, { unitPrice: 777, gstBps: 500 }], { currency: "EUR", fx: 91_777_777 });
    const [row] = rows(table(salesReport([d]), "Invoices and credit notes")) as Record<string, number>[];
    expect(row!.taxable! + row!.cgst! + row!.sgst! + row!.igst!).toBe(d.total_inr);
    expect(row!.igst).toBe(toInr(d.igst, d.fx_micro));
  });
});

describe("GST summary", () => {
  const sales = [
    sale("intra", [{ unitPrice: 1_000_000 }, { unitPrice: 500_000, sac: "998361", gstBps: 1200 }]),
    sale("inter", [{ unitPrice: 300_000 }]),
    sale("intra", [{ unitPrice: 100_000 }], { kind: "credit_note" }),
    sale("export_lut", [{ unitPrice: 700_000 }]),
  ];
  const bills = [bill({ claim: true, vendor_gstin: "27X" }), bill(), bill({ claim: true, cgst: 0, sgst: 0, igst: 5000, total: 105000, total_inr: 105000 }), bill({ reverse_charge: true, cgst: 0, sgst: 0, total: 100000, total_inr: 100000 })];
  const r = gstReport(sales, bills, true);
  it("groups GST on sales by SAC code and rate, and keeps LUT sales apart", () => {
    expect(rows(table(r, "GST on sales"))).toEqual([
      { sac: "998314", rate: 1800, taxable: 1_200_000, cgst: 81_000, sgst: 81_000, igst: 54_000, tax: 216_000 },
      { sac: "998361", rate: 1200, taxable: 500_000, cgst: 30_000, sgst: 30_000, igst: 0, tax: 60_000 },
    ]);
    expect(rows(table(r, "Exports and SEZ sales under LUT, no GST charged"))).toEqual([{ sac: "998314", taxable: 700_000 }]);
  });
  it("only counts the GST a person marked as claimable, and gives the difference for each tax", () => {
    expect(rows(table(r, "Summary"))).toEqual([
      { what: "GST on sales, after credit notes", cgst: 111_000, sgst: 111_000, igst: 54_000, tax: 276_000 },
      { what: "Less GST marked as claimable", cgst: -9_000, sgst: -9_000, igst: -5_000, tax: -23_000 },
      { what: "Difference", cgst: 102_000, sgst: 102_000, igst: 49_000, tax: 253_000 },
    ]);
  });
  it("lists GST not claimed and reverse charge bills for the CA", () => {
    expect(table(r, "GST paid but not marked as claimable").rows).toHaveLength(1);
    expect(table(r, "Reverse charge bills").rows).toHaveLength(1);
  });
  it("shows nothing about GST when the company isn't registered", () => expect(gstReport([], [], false).tables).toEqual([]));
});

describe("expenses and profit", () => {
  const sales = [sale("intra", [{ unitPrice: 1_000_000 }])];
  const bills = [bill({ claim: true }), bill(), bill({ category: "rent", cgst: 0, sgst: 0, amount: 50_000, total: 50_000, total_inr: 50_000 }), bill({ currency: "USD", cgst: 0, sgst: 0, amount: 1000, total: 1000, total_inr: 85_000 })];
  it("splits spending by category and counts claimable GST apart", () => {
    const t = table(expensesReport(bills), "By category");
    expect(rows(t)).toEqual([
      { category: "Software and hosting", total: 321_000, claimable: 18_000, cost: 303_000 },
      { category: "Rent", total: 50_000, claimable: 0, cost: 50_000 },
    ]);
    expect(total(t)).toMatchObject({ total: 371_000, cost: 353_000 });
  });
  it("leaves GST we collect and GST we can claim out of the profit", () => {
    const r = profitReport(sales, bills, 1_500);
    expect(rows(table(r, "Profit and loss"))).toEqual([
      { what: "Sales, without GST", amount: 1_000_000 },
      { what: "Software and hosting", amount: -303_000 },
      { what: "Rent", amount: -50_000 },
      { what: "Bank charges", amount: -1_500 },
      { what: "Total expenses", amount: -354_500 },
    ]);
    expect(total(table(r, "Profit and loss"))).toEqual({ what: "Profit", amount: 645_500 });
  });
  it("calls a loss a loss", () => expect(total(table(profitReport([], bills, 0), "Profit and loss"))).toEqual({ what: "Loss", amount: -353_000 }));
  it("adds bank charges kept from client payments to bills for bank charges", () => {
    const r = profitReport([], [bill({ category: "bank", cgst: 0, sgst: 0, amount: 200, total: 200, total_inr: 200 })], 300);
    expect(rows(table(r, "Profit and loss")).find((x) => x.what === "Bank charges")).toMatchObject({ amount: -500 });
  });
});

describe("CSV", () => {
  const r = expensesReport([bill({ vendor: "=HYPERLINK(\"http://x\")", description: "Desk, \"big\"\nand chair", total: 118050, total_inr: 118050, amount: 100050 })]);
  const csv = csvOf(r, ["Expenses", "May 2026"]);
  it("opens in Excel with the rupee sign and Indian names intact", () => {
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("\r\n");
  });
  it("can't be used to run a formula, and quotes commas, quotes and new lines", () => {
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain(`"Desk, ""big""\nand chair"`);
  });
  it("writes money as plain numbers that add up in a spreadsheet, minus signs included", () => {
    expect(csv).toContain(",1180.50");
    expect(csvOf(profitReport([], [bill()], 0), ["x"])).toContain("Software and hosting,-1180.00");
  });
  it("has every table on the page, with the same rows and total", () => {
    for (const t of r.tables) {
      expect(csv).toContain(t.title);
      for (const c of t.columns) expect(csv).toContain(c.label);
    }
    expect(csv.match(/^Total,/gm)).toHaveLength(r.tables.length);
  });
});

describe("a cell on the page", () => {
  it("shows dates, rupees, rates and minus signs the usual way", () => {
    const on = (type: "date" | "money" | "rate" | "count" | "text", v: string | number | null) => cellText(v, { key: "k", label: "L", type });
    expect([on("date", "2026-12-31"), on("money", 12500050), on("money", -100), on("money", 0), on("rate", 1800), on("count", 3), on("text", "x"), on("date", null)]).toEqual(["31 Dec 2026", "₹1,25,000.50", "−₹1.00", "₹0.00", "18%", "3", "x", ""]);
  });
  it("keeps the word Total when the first column holds dates", () => {
    const every = [agingReport([], "2026-12-31"), salesReport([sale("intra", [{ unitPrice: 100 }])]), expensesReport([bill()]), gstReport([], [bill(), bill({ reverse_charge: true })], true)];
    const totals = every.flatMap((r) => r.tables).filter((t) => t.total).map((t) => cellText(t.total![0], t.columns[0]!));
    expect(totals.length).toBeGreaterThan(8);
    expect(new Set(totals)).toEqual(new Set(["Total"]));
  });
});
