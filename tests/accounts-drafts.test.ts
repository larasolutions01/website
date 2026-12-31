/** Reopening a saved draft must show what was typed, and saving it again must not change the figures. */
import { describe, expect, it } from "vitest";
import { blankDocument, emailDraft, previewOf, toRaw } from "@/lib/accounts/drafts";
import { readDocument, type RawDocument } from "@/lib/accounts/input";
import type { Bank, Client, Doc, Settings } from "@/lib/accounts/types";
import { describeActivity } from "@/lib/server/staff/directory";

const settings = { legal_name: "Made Up Traders", gst_registered: true, state_code: "27", version: 3, default_due_days: null, default_terms: null, services: [] } as unknown as Settings;
const client = { id: "c", name: "Example Bakery", contact_name: null, country: "IN", state_code: "27", sez: false, notes: "private", archived: false, version: 2 } as unknown as Client;
const raw: RawDocument = {
  currency: "USD", fx: "85.255", place_of_supply: "29", pay_igst: false, due_days: "30", reference: "PO-1", notes: "Line one\nLine two", terms: "",
  lines: [
    { description: "A", sac: "9983", qty: "2.125", price: "1000.05", discountKind: "percent", discount: "12.5", gst: "18" },
    { description: "B", sac: "9984", qty: "1", price: "500.00", discountKind: "amount", discount: "20.50", gst: "0.25" },
    { description: "C", sac: "", qty: "10", price: "0.10", discountKind: "percent", discount: "", gst: "5" },
  ],
};
const read = (r: RawDocument, c = client) => {
  const out = readDocument(r, settings, c);
  if (!out.ok) throw new Error(JSON.stringify(out.errors));
  return out.data;
};

describe("drafts", () => {
  it("reopens exactly as typed, and saves back to the same figures", () => {
    const saved = read(raw) as unknown as Doc;
    expect(toRaw(saved, "27")).toEqual(raw);
    expect(read(toRaw(saved, "27"))).toEqual(saved);
  });
  it("follows the client's state unless another place of supply was chosen", () => {
    const saved = read({ ...raw, place_of_supply: "" }) as unknown as Doc;
    expect(saved.place_of_supply).toBe("27");
    expect(toRaw(saved, "27").place_of_supply).toBe("");
  });
  it("starts empty where nothing is set, never with a made-up rate, code or number of days", () => {
    const b = blankDocument(settings);
    expect(b).toMatchObject({ due_days: "", terms: "" });
    expect(b.lines[0]).toMatchObject({ sac: "", gst: "", price: "" });
    expect(blankDocument({ default_due_days: 0, default_terms: "T" })).toMatchObject({ due_days: "0", terms: "T" });
  });
  it("keeps private notes and settings that aren't printed out of the preview", () => {
    const p = JSON.stringify(previewOf(read(raw) as unknown as Doc, client, settings, {} as Bank));
    expect(p).not.toContain('"private"');
    expect(p).not.toContain("default_due_days");
  });
  it("starts an email with the right number, amount and date", () => {
    const d = { ...read({ ...raw, currency: "INR", fx: "" }), kind: "invoice", number: "20261231-001", due_date: "2027-01-30", company_snapshot: settings, client_snapshot: client } as unknown as Doc;
    const m = emailDraft(d);
    expect(m.subject).toBe("Invoice 20261231-001 from Made Up Traders");
    expect(m.body).toContain("Hello Example Bakery,");
    expect(m.body).toContain("due on 30 Jan 2027");
    expect(m.body).toMatch(/for ₹[\d,]+\.\d\d\./);
  });
});

describe("activity log wording", () => {
  it("has plain words for every action the accounts database logs", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = ["0005_accounts", "0006_payments", "0007_expenses"].map((f) => readFileSync(`supabase/migrations/${f}.sql`, "utf8")).join();
    const actions = new Set([...sql.matchAll(/'((?:settings|bank|client|draft|document|payment|refund|credit|vendor|bill|recurring)\.[a-z_]+)'/g)].map((m) => m[1]!));
    expect(actions.size).toBeGreaterThanOrEqual(32);
    for (const action of actions) expect(describeActivity({ action, target: "X", details: {} }), action).not.toContain(action);
  });
});
