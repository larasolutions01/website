import { describe, expect, it } from "vitest";
import { amountInWords, formatAmount, formatMoney, mulDiv, parseMoney, parsePercent, parseQty, toInr } from "@/lib/accounts/money";
import { checkGstin, computeDocument, gstinProblem, taxModeFor, taxSummary, type LineInput } from "@/lib/accounts/gst";

describe("reading and showing money", () => {
  it("reads typed amounts into whole paise, exactly", () => {
    expect(["1,25,000.50", "0.1", "99", " 7.05 ", "1.005", "-5", "", "abc", "1e5", "1.2.3"].map(parseMoney)).toEqual([12500050, 10, 9900, 705, null, null, null, null, null, null]);
  });
  it("reads quantities and percentages", () => {
    expect(["1", "2.5", "0.125", "0", "1.0001", "-1"].map(parseQty)).toEqual([1000, 2500, 125, null, null, null]);
    expect(["18", "2.5", "0", "100", "100.01", "x"].map(parsePercent)).toEqual([1800, 250, 0, 10000, null, null]);
  });
  it("uses Indian grouping for rupees and thousands for other currencies", () => {
    expect([12500000, 0, 5, 100000, 1234567890123].map((v) => formatAmount(v))).toEqual(["1,25,000.00", "0.00", "0.05", "1,000.00", "12,34,56,78,901.23"]);
    expect(formatMoney(12500000)).toBe("₹1,25,000.00");
    expect(formatMoney(12500000, "USD")).toBe("USD 125,000.00");
    expect(formatMoney(-150)).toBe("-₹1.50");
  });
  it("writes amounts in lakh and crore", () => {
    expect(amountInWords(12500000)).toBe("Rupees One Lakh Twenty-Five Thousand Only");
    expect(amountInWords(1234567850)).toBe("Rupees One Crore Twenty-Three Lakh Forty-Five Thousand Six Hundred Seventy-Eight and Paise Fifty Only");
    expect(amountInWords(5)).toBe("Rupees Zero and Paise Five Only");
    expect(amountInWords(100000000000 * 100)).toBe("Rupees Ten Thousand Crore Only");
    expect(amountInWords(125000050, "USD")).toBe("US Dollars One Million Two Hundred Fifty Thousand and Cents Fifty Only");
  });
  it("rounds halves up without losing paise on large sums", () => {
    expect([mulDiv(5, 1, 2), mulDiv(4, 1, 3), mulDiv(5, 1, 3)]).toEqual([3, 1, 2]);
    expect(mulDiv(900_000_000_000_001, 1000, 1000)).toBe(900_000_000_000_001);
  });
  it("converts to rupees with the typed exchange rate", () => {
    expect(toInr(10000, 85_250_000)).toBe(852500); // USD 100.00 at 85.25
    expect(toInr(12345, 1_000_000)).toBe(12345);
  });
});

const line = (over: Partial<LineInput> = {}): LineInput => ({ description: "Work", sac: "9983", qtyMilli: 1000, unitPrice: 10000000, discount: null, gstBps: 1800, ...over });

describe("GST", () => {
  it("splits CGST and SGST in the same state", () => {
    const d = computeDocument([line()], "intra");
    expect(d).toMatchObject({ taxable: 10000000, cgst: 900000, sgst: 900000, igst: 0, total: 11800000 });
  });
  it("charges IGST in another state", () => {
    expect(computeDocument([line()], "inter")).toMatchObject({ taxable: 10000000, cgst: 0, sgst: 0, igst: 1800000, total: 11800000 });
  });
  it("charges nothing when unregistered or exporting under an LUT", () => {
    for (const mode of ["none", "export_lut", "sez_lut"] as const) expect(computeDocument([line()], mode)).toMatchObject({ cgst: 0, sgst: 0, igst: 0, total: 10000000 });
    for (const mode of ["export_igst", "sez_igst"] as const) expect(computeDocument([line()], mode)).toMatchObject({ igst: 1800000, total: 11800000 });
  });
  it("rounds each line to the nearest paisa and adds up exactly", () => {
    // 33.33 at 18%: half is 2.9997 → 3.00 each
    const d = computeDocument([line({ unitPrice: 3333 }), line({ unitPrice: 3333 }), line({ unitPrice: 1, gstBps: 500 })], "intra");
    expect(d.lines.map((l) => [l.taxable, l.cgst, l.sgst, l.igst, l.total])).toEqual([
      [3333, 300, 300, 0, 3933],
      [3333, 300, 300, 0, 3933],
      [1, 0, 0, 0, 1],
    ]);
    expect(d.total).toBe(d.taxable + d.cgst + d.sgst + d.igst);
    expect(d.total).toBe(d.lines.reduce((n, l) => n + l.total, 0));
  });
  it("takes discounts off before tax, as a percentage or an amount", () => {
    expect(computeDocument([line({ discount: { kind: "percent", bps: 1000 } })], "inter")).toMatchObject({ gross: 10000000, discount: 1000000, taxable: 9000000, igst: 1620000 });
    expect(computeDocument([line({ discount: { kind: "amount", value: 500000 } })], "inter")).toMatchObject({ discount: 500000, taxable: 9500000, igst: 1710000 });
    expect(() => computeDocument([line({ discount: { kind: "amount", value: 10000001 } })], "inter")).toThrow(/discount/i);
  });
  it("handles part quantities", () => {
    expect(computeDocument([line({ qtyMilli: 2500, unitPrice: 9999 })], "none").taxable).toBe(24998); // 249.975 → 249.98
  });
  it("stays consistent over many made-up documents", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 2000; i++) {
      const lines = Array.from({ length: 1 + rnd(6) }, () => line({ qtyMilli: 1 + rnd(50000), unitPrice: rnd(90_000_000), gstBps: [500, 1200, 1800, 2800][rnd(4)]!, discount: rnd(3) ? null : { kind: "percent", bps: rnd(10001) } }));
      const a = computeDocument(lines, "intra");
      const b = computeDocument(lines, "inter");
      expect(a.total).toBe(a.taxable + a.cgst + a.sgst);
      expect(a.cgst).toBe(a.sgst);
      expect(Math.abs(a.cgst + a.sgst - b.igst)).toBeLessThanOrEqual(lines.length); // at most a paisa a line apart
      for (const v of [a.total, a.taxable, a.cgst, b.igst]) expect(Number.isSafeInteger(v)).toBe(true);
    }
  });
  it("groups tax by SAC and rate for the invoice", () => {
    const d = computeDocument([line(), line({ sac: "9982" }), line({ unitPrice: 100 })], "intra");
    expect(taxSummary(d.lines)).toEqual([
      { sac: "9983", gstBps: 1800, taxable: 10000100, cgst: 900009, sgst: 900009, igst: 0 },
      { sac: "9982", gstBps: 1800, taxable: 10000000, cgst: 900000, sgst: 900000, igst: 0 },
    ]);
  });
});

describe("which GST applies", () => {
  const base = { registered: true, companyState: "27", country: "IN", sez: false, placeOfSupply: "27", payIgst: false };
  it("follows the place of supply", () => {
    expect(taxModeFor(base)).toBe("intra");
    expect(taxModeFor({ ...base, placeOfSupply: "29" })).toBe("inter");
    expect(taxModeFor({ ...base, sez: true })).toBe("sez_lut");
    expect(taxModeFor({ ...base, sez: true, payIgst: true })).toBe("sez_igst");
    expect(taxModeFor({ ...base, country: "US", placeOfSupply: null })).toBe("export_lut");
    expect(taxModeFor({ ...base, country: "US", placeOfSupply: null, payIgst: true })).toBe("export_igst");
    expect(taxModeFor({ ...base, registered: false, placeOfSupply: "29" })).toBe("none");
  });
});

describe("GSTIN check", () => {
  it("accepts a well-formed number with the right check digit only", () => {
    // The published sample number from GST documentation, not a client's.
    expect(checkGstin("27AAPFU0939F1ZV")).toBe(true);
    expect(checkGstin("27AAPFU0939F1ZX")).toBe(false);
    expect(checkGstin("27aapfu0939f1zv")).toBe(false);
    expect(gstinProblem("27AAPFU0939F1ZV", "27")).toBeNull();
    expect(gstinProblem("27AAPFU0939F1ZV", "29")).toMatch(/state/i);
    expect(gstinProblem("nonsense", "27")).toMatch(/GSTIN/);
  });
});
