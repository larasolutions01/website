/** The invoice PDF: read back with a PDF reader, so this checks what is really on the page. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { jsPDF } from "jspdf";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { computeDocument, type LineInput, type TaxMode } from "@/lib/accounts/gst";
import { PRINTABLE, unprintable } from "@/lib/accounts/input";
import { toInr } from "@/lib/accounts/money";
import { pdfFileName, renderDocument, renderStatement, statementFileName, type StatementDoc } from "@/lib/accounts/pdf";
import type { Doc, StatementRow } from "@/lib/accounts/types";

const font = (n: string) => readFileSync(path.resolve(__dirname, `../public/fonts/noto-sans-${n}.ttf`)).toString("base64");
const fonts = { regular: font("regular"), bold: font("bold") };
const LINE: LineInput = { description: "Made-up website design", sac: "998314", qtyMilli: 1000, unitPrice: 12_500_000, discount: null, gstBps: 1800 };

function makeDoc(over: Partial<Doc> = {}, mode: TaxMode = "intra", lines: LineInput[] = [LINE]): Doc {
  const c = computeDocument(lines, mode);
  const fx = over.fx_micro ?? 1_000_000;
  return {
    id: "11111111-1111-4111-8111-111111111111", kind: "invoice", status: "issued", number: "20261231-001", client_id: "c", issue_date: "2026-12-31", due_date: "2027-01-15", due_days: 15,
    currency: "INR", fx_micro: fx, place_of_supply: "27", pay_igst: false, tax_mode: mode, ...c, total_inr: toInr(c.total, fx), reference: null, notes: null, terms: "Pay on time.", source_id: null, recurring_id: null, against_id: null, against_number: null, against_date: null, reason: null,
    client_snapshot: { name: "Example Bakery", contact_name: null, email: null, phone: null, address: "2 Sample Street", city: "Pune", state_code: "27", postal_code: "411001", country: "IN", gstin: "27AAPFU0939F1ZV", sez: false },
    company_snapshot: { legal_name: "Made Up Traders", trade_name: null, address: "1 Test Road", city: "Thane", state_code: "27", postal_code: "400001", email: null, phone: null, website: null, gst_registered: mode !== "none", gstin: mode === "none" ? null : "27AAPFU0939F1ZV", pan: null, lut_number: null, signatory: null, logo_path: null },
    bank_snapshot: { account_name: "Made Up Traders", bank_name: "Test Bank", account_number: "000011112222", ifsc: "TEST0000001", branch: null, swift: null, upi: null },
    pdf_path: null, cancelled_pdf_path: null, created_at: "", updated_at: "", created_by_name: null, issued_at: null, issued_by_name: null, cancelled_at: null, cancelled_by_name: null, cancel_reason: null, version: 2, ...over,
  };
}
const read = (d: Doc) => readBack(renderDocument(jsPDF, d, { fonts }));
async function readBack(made: jsPDF) {
  const data = new Uint8Array(made.output("arraybuffer"));
  const bytes = data.byteLength;
  const pdf = await getDocument({ data, verbosity: 0 }).promise;
  const pages: string[] = [];
  let outside = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const { items } = await (await pdf.getPage(i)).getTextContent();
    const t = items.filter((x) => "str" in x) as { str: string; width: number; transform: number[] }[];
    outside += t.filter((x) => x.str.trim() && x.transform[1] === 0 && (x.transform[4]! < 0 || x.transform[4]! + x.width > 595.5 || x.transform[5]! < 0 || x.transform[5]! > 842)).length;
    pages.push(t.map((x) => x.str).join(" ").replace(/\s+/g, " "));
  }
  return { text: pages.join(" "), pages, bytes, outside };
}

describe("invoice PDF", { concurrent: true, timeout: 20_000 }, () => {
  it("shows everything Rule 46 asks for on a same-state tax invoice", async () => {
    const { text, bytes, pages } = await read(makeDoc());
    for (const s of ["TAX INVOICE", "ORIGINAL FOR RECIPIENT", "Made Up Traders", "1 Test Road", "GSTIN: 27AAPFU0939F1ZV", "20261231-001", "31 Dec 2026", "15 Jan 2027", "Example Bakery", "2 Sample Street",
      "Place of supply", "Maharashtra (27)", "998314", "Made-up website design", "CGST", "SGST", "9%", "Reverse charge", "No", "Authorised signatory"]) expect(text, s).toContain(s);
    expect(text).not.toContain("IGST");
    expect(pages).toHaveLength(1);
    expect(bytes).toBeLessThan(200_000);
  });
  it("prints ₹, Indian commas and the amount in lakh", async () => {
    const { text } = await read(makeDoc());
    expect(text).toContain("₹1,47,500.00"); // 1,25,000 + 18%
    expect(text).toContain("1,25,000.00");
    expect(text).toContain("Rupees One Lakh Forty-Seven Thousand Five Hundred Only");
  });
  it("shows IGST for another state", async () => {
    const { text } = await read(makeDoc({ place_of_supply: "29" }, "inter"));
    expect(text).toContain("IGST");
    expect(text).toContain("Karnataka (29)");
    expect(text).not.toMatch(/CGST|SGST/);
  });
  it("never mentions GST when not registered, and isn't called a tax invoice", async () => {
    const { text } = await read(makeDoc({ client_snapshot: { ...makeDoc().client_snapshot!, gstin: null } }, "none"));
    expect(text).toContain("INVOICE");
    expect(text).not.toMatch(/GST|TAX INVOICE|Taxable|SAC|Place of supply|Reverse charge/i);
  });
  it("carries the export wording, currency, rate and rupee value", async () => {
    const base = makeDoc();
    const d = makeDoc({ currency: "USD", fx_micro: 85_250_000, place_of_supply: null, client_snapshot: { ...base.client_snapshot!, country: "US", state_code: null, gstin: null }, company_snapshot: { ...base.company_snapshot!, lut_number: "AD000000" } }, "export_lut");
    const { text } = await read(d);
    for (const s of ["UNDER BOND OR LETTER OF UNDERTAKING", "AD000000", "USD 125,000.00", "85.25", "₹1,06,56,250.00", "United States", "US Dollars One Hundred Twenty-Five Thousand Only"]) expect(text, s).toContain(s);
  });
  it("names quotes and proformas as such, without calling them invoices for tax", async () => {
    const q = (await read(makeDoc({ kind: "quote", number: "Q-20261231-001" }))).text;
    expect(q).toContain("QUOTATION");
    expect(q).toContain("Valid until");
    expect(q).not.toMatch(/TAX INVOICE|ORIGINAL FOR RECIPIENT/);
    expect((await read(makeDoc({ kind: "proforma" }))).text).toContain("PROFORMA INVOICE");
  });
  it("marks drafts and cancelled copies on every page", async () => {
    const lines = Array.from({ length: 45 }, (_, i) => ({ ...LINE, description: `Made-up item ${i + 1}` }));
    const draft = await read(makeDoc({ status: "draft", number: null, issue_date: null, due_date: null }, "intra", lines));
    expect(draft.pages.length).toBeGreaterThan(1);
    for (const p of draft.pages) expect(p).toContain("DRAFT");
    const cancelled = await read(makeDoc({ status: "cancelled", cancelled_at: "2026-12-31T10:00:00Z", cancel_reason: "a private reason" }, "intra", lines));
    for (const p of cancelled.pages) expect(p).toContain("CANCELLED");
    expect(cancelled.text).not.toContain("private reason");
  });
  it("keeps long documents inside the page and loses no lines", async () => {
    const lines = Array.from({ length: 100 }, (_, i) => ({ ...LINE, description: `Item ${i + 1}: ${"a long made-up description ".repeat(6)}`, unitPrice: 99_999_999_999, discount: { kind: "percent" as const, bps: 1050 } }));
    const { text, outside, pages } = await read(makeDoc({ terms: "Long terms. ".repeat(150), notes: "Note. ".repeat(100), reference: "PO-1" }, "intra", lines));
    for (let i = 1; i <= 100; i++) expect(text).toContain(`Item ${i}:`);
    expect(outside).toBe(0);
    pages.forEach((p, i) => expect(p).toContain(`Page ${i + 1} of ${pages.length}`));
  });
  it("breaks up words too long for their column", async () => {
    const { outside } = await read(makeDoc({}, "intra", [{ ...LINE, description: "x".repeat(300) }]));
    expect(outside).toBe(0);
  });
  it("leaves bank details out when none are set", async () => {
    expect((await read(makeDoc())).text).toContain("000011112222");
    expect((await read(makeDoc({ bank_snapshot: null }))).text).not.toMatch(/Bank|Not set/);
  });
  it("can print every character the forms accept", () => {
    const pdf = new jsPDF();
    for (const [name, data] of Object.entries(fonts)) {
      pdf.addFileToVFS(`${name}.ttf`, data);
      pdf.addFont(`${name}.ttf`, name, "normal");
      pdf.setFont(name);
      const map = (pdf.getFont() as unknown as { metadata: { cmap: { unicode: { codeMap: Record<number, number> } } } }).metadata.cmap.unicode.codeMap;
      expect([...PRINTABLE].filter((c) => !map[c.codePointAt(0)!])).toEqual([]);
    }
    expect(unprintable(PRINTABLE)).toBe("");
  });
  it("shows everything Rule 53 asks for on a credit note", async () => {
    const credit = makeDoc({ kind: "credit_note", number: "CN-20261231-001", against_number: "20261130-007", against_date: "2026-11-30", reason: "Work not done", bank_snapshot: null, terms: null, due_days: 0, due_date: "2026-12-31" });
    const { text, outside } = await read(credit);
    for (const s of ["CREDIT NOTE", "CN-20261231-001", "31 Dec 2026", "Against invoice", "20261130-007", "Invoice date", "30 Nov 2026", "Made Up Traders", "GSTIN: 27AAPFU0939F1ZV", "Example Bakery", "2 Sample Street", "Maharashtra (27)",
      "Reason", "Work not done", "998314", "18%", "1,25,000.00", "CGST", "SGST", "Total credited", "₹1,47,500.00", "Authorised signatory"]) expect(text, s).toContain(s);
    expect(text).not.toMatch(/TAX INVOICE|ORIGINAL FOR RECIPIENT|Due date|Bank details|Qty|Reverse charge/);
    expect(outside).toBe(0);
    expect((await read({ ...credit, status: "draft", number: null, issue_date: null })).text).toContain("DRAFT");
    expect((await read({ ...makeDoc({}, "none"), kind: "credit_note", against_number: "1", against_date: "2026-11-30", reason: "Why", client_snapshot: { ...credit.client_snapshot!, gstin: null } })).text).not.toMatch(/GST|Taxable|SAC/);
  });
  it("gives the file a safe name", () => expect(pdfFileName({ number: "LS/20261231-001", kind: "invoice", status: "issued" })).toBe("LS-20261231-001.pdf"));
});

describe("statement of account PDF", () => {
  const base = makeDoc();
  const row = (over: Partial<StatementRow>): StatementRow => ({ on: "2026-12-01", type: "invoice", id: "x", ref: "20261201-001", method: null, debit: 0, credit: 0, balance: 0, ...over });
  const st = (over: Partial<StatementDoc> = {}): StatementDoc => ({
    company: base.company_snapshot!, client: base.client_snapshot!, currency: "INR", from: "2026-04-01", to: "2026-12-31", made: "2026-12-31", opening: 50_000, closing: 6_850_000, debit: 11_800_000, credit: 5_000_000,
    rows: [row({ debit: 11_800_000, balance: 11_850_000 }), row({ type: "payment", ref: "UTR-77", method: "upi", credit: 4_000_000, balance: 7_850_000 }), row({ type: "tds", ref: "20261201-001", method: "upi", credit: 1_000_000, balance: 6_850_000 })], ...over,
  });
  it("shows both parties, every entry, TDS on its own line and the closing balance", async () => {
    const { text, outside } = await readBack(renderStatement(jsPDF, st(), { fonts }));
    for (const s of ["STATEMENT OF ACCOUNT", "Made Up Traders", "Example Bakery", "1 Apr 2026", "31 Dec 2026", "Opening balance", "500.00", "Invoice 20261201-001", "1,18,000.00", "Payment received (upi, UTR-77)", "TDS deducted on 20261201-001", "10,000.00", "Balance to be paid", "₹68,500.00"]) expect(text, s).toContain(s);
    expect(outside).toBe(0);
  });
  it("says when the client is in credit, or owes nothing", async () => {
    expect((await readBack(renderStatement(jsPDF, st({ closing: -500, rows: [] }), { fonts }))).text).toMatch(/In credit.*₹5\.00/);
    expect((await readBack(renderStatement(jsPDF, st({ closing: 0, opening: 0, rows: [] }), { fonts }))).text).toContain("Nothing in this period");
  });
  it("runs over pages without losing entries", async () => {
    const rows = Array.from({ length: 150 }, (_, i) => row({ ref: `INV-${i + 1}-`, debit: 99_999_999_999, balance: 99_999_999_999 * (i + 1) }));
    const { text, pages, outside } = await readBack(renderStatement(jsPDF, st({ rows }), { fonts }));
    expect(pages.length).toBeGreaterThan(3);
    for (let i = 1; i <= 150; i++) expect(text).toContain(`INV-${i}-`);
    expect(outside).toBe(0);
  });
  it("names the file after the client and period", () => expect(statementFileName({ name: "A/B: Bakery & Sons" }, { from: "2026-04-01", to: "2026-12-31" })).toBe("statement-A-B-Bakery-Sons-2026-04-01-to-2026-12-31.pdf"));
});
