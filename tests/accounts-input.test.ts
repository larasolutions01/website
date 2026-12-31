/** Checking what people type into the Accounts forms, and what stops a document being issued. */
import { describe, expect, it } from "vitest";
import { buildFigures, issueProblems, readBank, readClient, readDocument, readSettings, unprintable, type RawDocument } from "@/lib/accounts/input";
import { statusOf, todayIst, type Client, type Settings } from "@/lib/accounts/types";

const from = (o: Record<string, string>) => (k: string) => o[k] ?? "";
const errorsOf = (r: { ok: boolean; errors?: Record<string, string> }) => (r.ok ? {} : r.errors!);

const settings: Settings = {
  legal_name: "Made Up Traders", trade_name: null, address: "1 Test Road", city: "Thane", state_code: "27", postal_code: "400001", email: null, phone: null, website: null,
  gst_registered: true, gstin: "27AAPFU0939F1ZV", pan: null, lut_number: null, signatory: null, logo_path: null, invoice_prefix: "", default_terms: null, default_due_days: null, services: [], version: 1,
};
const client: Client = {
  id: "11111111-1111-4111-8111-111111111111", name: "Example Bakery", contact_name: null, email: null, phone: null, address: "2 Sample Street", city: "Pune", state_code: "27", postal_code: null, country: "IN",
  gstin: null, sez: false, currency: "INR", due_days: null, notes: null, archived: false, version: 1,
};
const line = { description: "Made-up service", sac: "9983", qty: "1", price: "10,000", discountKind: "percent", discount: "", gst: "18" };
const raw = (over: Partial<RawDocument> = {}): RawDocument => ({ currency: "INR", fx: "", place_of_supply: "", pay_igst: false, due_days: "15", reference: "", notes: "", terms: "", lines: [line], ...over });

describe("settings", () => {
  const good = { legal_name: "Made Up Traders", address: "1 Test Road", state_code: "27", gst_registered: "yes", gstin: "27aapfu0939f1zv", services: "[]" };
  it("reads and tidies what was typed, leaving blanks as not set", () => {
    const r = readSettings(from(good));
    expect(r).toMatchObject({ ok: true, data: { gstin: "27AAPFU0939F1ZV", gst_registered: true, phone: null, invoice_prefix: "", default_due_days: null } });
  });
  it("checks the GSTIN, its state and the PAN inside it", () => {
    expect(errorsOf(readSettings(from({ ...good, gstin: "27AAPFU0939F1ZX" }))).gstin).toBeTruthy();
    expect(errorsOf(readSettings(from({ ...good, state_code: "29" }))).gstin).toBeTruthy();
    expect(errorsOf(readSettings(from({ ...good, pan: "ABCDE1234F" }))).pan).toBeTruthy();
    expect(readSettings(from({ ...good, pan: "AAPFU0939F" })).ok).toBe(true);
  });
  it("drops the GSTIN when not registered, and leaves the answer open if none was given", () => {
    expect(readSettings(from({ ...good, gst_registered: "no" }))).toMatchObject({ ok: true, data: { gst_registered: false, gstin: null, lut_number: null } });
    expect(readSettings(from({ ...good, gst_registered: "" }))).toMatchObject({ ok: true, data: { gst_registered: null, gstin: null } });
  });
  it("keeps the prefix short enough for a 16-character number", () => {
    expect(errorsOf(readSettings(from({ ...good, invoice_prefix: "LARA" }))).invoice_prefix).toBeTruthy();
    expect(readSettings(from({ ...good, invoice_prefix: "ls/" }))).toMatchObject({ ok: true, data: { invoice_prefix: "LS/" } });
  });
  it("reads the saved services", () => {
    const services = JSON.stringify([{ name: "Website", sac: "998314", gst: "18" }, { name: "", sac: "", gst: "" }]);
    expect(readSettings(from({ ...good, services }))).toMatchObject({ ok: true, data: { services: [{ name: "Website", sac: "998314", gstBps: 1800 }] } });
    expect(errorsOf(readSettings(from({ ...good, services: JSON.stringify([{ name: "Website", sac: "abc", gst: "18" }]) }))).services).toBeTruthy();
  });
});

describe("bank details", () => {
  it("checks the shape of the account number and IFSC", () => {
    expect(readBank(from({ account_name: "A", bank_name: "B", account_number: "0000 1111 2222", ifsc: "test0000001" }))).toMatchObject({ ok: true, data: { account_number: "000011112222", ifsc: "TEST0000001" } });
    expect(Object.keys(errorsOf(readBank(from({ account_name: "A", bank_name: "B", account_number: "12", ifsc: "NOPE" })))).sort()).toEqual(["account_number", "ifsc"]);
  });
  it("wants the name, bank and IFSC once an account number is given", () => {
    expect(Object.keys(errorsOf(readBank(from({ account_number: "000011112222" })))).sort()).toEqual(["account_name", "bank_name", "ifsc"]);
    expect(readBank(from({})).ok).toBe(true); // clearing everything is allowed
  });
});

describe("clients", () => {
  const good = { name: "Example Bakery", country: "IN", state_code: "27", currency: "INR" };
  it("reads a client", () => expect(readClient(from({ ...good, due_days: "30" }))).toMatchObject({ ok: true, data: { name: "Example Bakery", due_days: 30, sez: false, gstin: null } }));
  it("needs a name and, in India, a state", () => {
    expect(Object.keys(errorsOf(readClient(from({ country: "IN", currency: "INR" })))).sort()).toEqual(["name", "state_code"]);
  });
  it("has no Indian state, GSTIN or SEZ for a client abroad", () => {
    expect(readClient(from({ ...good, country: "US", gstin: "27AAPFU0939F1ZV", sez: "on" }))).toMatchObject({ ok: true, data: { state_code: null, gstin: null, sez: false } });
  });
  it("refuses a GSTIN from another state", () => expect(errorsOf(readClient(from({ ...good, state_code: "29", gstin: "27AAPFU0939F1ZV" }))).gstin).toBeTruthy());
  it("refuses text the PDF can't print, except in private notes", () => {
    expect(errorsOf(readClient(from({ ...good, name: "बेकरी" }))).name).toContain("print");
    expect(readClient(from({ ...good, notes: "बेकरी 🙂" })).ok).toBe(true);
    expect(unprintable("Café – ₹500 “ok”")).toBe("");
  });
});

describe("documents", () => {
  it("works out the totals from what was typed", () => {
    const r = readDocument(raw(), settings, client);
    expect(r).toMatchObject({ ok: true, data: { tax_mode: "intra", taxable: 1_000_000, cgst: 90_000, sgst: 90_000, igst: 0, total: 1_180_000, total_inr: 1_180_000, place_of_supply: "27", due_days: 15 } });
  });
  it("uses IGST for another state, or when the place of supply is changed", () => {
    expect(readDocument(raw(), settings, { ...client, state_code: "29" })).toMatchObject({ ok: true, data: { tax_mode: "inter", igst: 180_000, cgst: 0 } });
    expect(readDocument(raw({ place_of_supply: "29" }), settings, client)).toMatchObject({ ok: true, data: { tax_mode: "inter", place_of_supply: "29" } });
  });
  it("adds no GST when the company isn't registered", () => {
    const unregistered = { ...settings, gst_registered: false, gstin: null };
    expect(readDocument(raw(), unregistered, client)).toMatchObject({ ok: true, data: { tax_mode: "none", cgst: 0, igst: 0, total: 1_000_000 } });
  });
  it("ignores any total sent by the browser", () => {
    const r = readDocument({ ...raw(), total: 1, lines: [{ ...line, total: 1 }] } as unknown as RawDocument, settings, client);
    expect(r).toMatchObject({ ok: true, data: { total: 1_180_000 } });
  });
  it("needs an exchange rate for other currencies, and stores the rupee value", () => {
    const abroad = { ...client, country: "US", state_code: null };
    expect(errorsOf(readDocument(raw({ currency: "USD" }), settings, abroad)).fx).toBeTruthy();
    expect(readDocument(raw({ currency: "USD", fx: "85.25" }), settings, abroad)).toMatchObject({ ok: true, data: { tax_mode: "export_lut", total: 1_000_000, fx_micro: 85_250_000, total_inr: 85_250_000, place_of_supply: null } });
    expect(readDocument(raw({ fx: "85.25" }), settings, client)).toMatchObject({ ok: true, data: { fx_micro: 1_000_000 } }); // rupees are always 1
  });
  it("points at the line that's wrong", () => {
    const bad = [{ ...line, price: "ten" }, { ...line, description: "" }, { ...line, qty: "0" }, { ...line, gst: "" }, { ...line, discount: "101" }, { ...line, discountKind: "amount", discount: "10,000.01" }, { ...line, sac: "12a" }];
    const e = errorsOf(readDocument(raw({ lines: bad }), settings, client));
    expect(Object.keys(e).sort()).toEqual(["lines.0.price", "lines.1.description", "lines.2.qty", "lines.3.gst", "lines.4.discount", "lines.5.discount", "lines.6.sac"]);
  });
  it("needs at least one line and no more than 100", () => {
    expect(errorsOf(readDocument(raw({ lines: [] }), settings, client)).lines).toBeTruthy();
    expect(errorsOf(readDocument(raw({ lines: Array(101).fill(line) }), settings, client)).lines).toBeTruthy();
  });
  it("refuses amounts too large to keep exact, instead of failing", () => {
    expect(readDocument(raw({ lines: [{ ...line, qty: "1000000", price: "10000000000" }] }), settings, client).ok).toBe(false);
  });
});

describe("what stops a document being issued", () => {
  const doc = (over: Partial<RawDocument> = {}, s = settings, c = client) => {
    const r = readDocument(raw(over), s, c);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    return { kind: "invoice" as const, ...r.data };
  };
  const problems = (d: ReturnType<typeof doc>, s = settings, c = client) => issueProblems(d, s, c).join(" ");
  it("is nothing when everything is filled in", () => expect(problems(doc())).toBe(""));
  it("asks for company details that aren't set", () => {
    const empty = { ...settings, legal_name: null, address: null, state_code: null, gst_registered: null, gstin: null };
    const text = problems(doc(), empty);
    for (const w of ["legal name", "address", "state", "GST"]) expect(text).toContain(w);
    expect(problems(doc(), { ...settings, gstin: null })).toContain("GSTIN");
  });
  it("asks for the client's address", () => expect(problems(doc(), settings, { ...client, address: null })).toContain("address"));
  it("asks for a SAC code and a GST rate on each line", () => {
    expect(problems(doc({ lines: [{ ...line, sac: "" }] }))).toContain("SAC");
    expect(problems(doc({ lines: [{ ...line, gst: "0" }] }))).toContain("0%");
    const free = { ...settings, gst_registered: false, gstin: null };
    expect(problems(doc({ lines: [{ ...line, sac: "", gst: "" }] }, free), free)).toBe("");
  });
  it("asks for the LUT number on an export without IGST", () => {
    const abroad = { ...client, country: "US", state_code: null };
    const d = doc({ currency: "USD", fx: "85.25" }, settings, abroad);
    expect(problems(d, settings, abroad)).toContain("LUT");
    expect(problems(d, { ...settings, lut_number: "AD000000" }, abroad)).toBe("");
    expect(problems({ ...d, kind: "quote" as never }, settings, abroad)).toBe("");
  });
  it("won't issue for nothing", () => expect(problems(doc({ lines: [{ ...line, price: "0" }] }))).toContain("zero"));
  it("recalculates when the client moves state", () => {
    const d = doc();
    expect(buildFigures(d, settings, { ...client, state_code: "29" }).tax_mode).toBe("intra"); // place of supply on the document decides
    expect(buildFigures(d, { ...settings, state_code: "29" }, client).tax_mode).toBe("inter");
  });
});

describe("status", () => {
  const d = { status: "issued" as const, kind: "invoice" as const, due_date: "2026-12-31" };
  it("turns overdue the day after the due date, in India time", () => {
    expect(statusOf(d, "2026-12-31")).toBe("issued");
    expect(statusOf(d, "2027-01-01")).toBe("overdue");
    expect(statusOf({ ...d, kind: "quote" }, "2027-01-01")).toBe("expired");
    expect(statusOf({ ...d, status: "cancelled" }, "2027-01-01")).toBe("cancelled");
    expect(todayIst(new Date("2026-12-31T18:29:59Z"))).toBe("2026-12-31");
    expect(todayIst(new Date("2026-12-31T18:30:00Z"))).toBe("2027-01-01");
  });
});
