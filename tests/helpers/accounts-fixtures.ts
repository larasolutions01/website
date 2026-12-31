/** Made-up staff, clients and documents for the local test database. */
import { randomUUID } from "node:crypto";
import { computeDocument, type LineInput, type TaxMode } from "@/lib/accounts/gst";
import { createUser, newEmail, newToken, rest, rpc, sha256 } from "./local-supabase";
import type { Role } from "@/lib/staff/roles";

const must = <T extends { ok: boolean; body: unknown }>(r: T) => {
  if (!r.ok) throw new Error(JSON.stringify(r.body));
  return r;
};

/** A staff row put straight in the table (sign-in itself is covered by the staff tests). */
export async function makeStaff(role: Role) {
  const email = newEmail(role);
  const id = await createUser(email);
  must(await rest("staff_members", { method: "POST", body: JSON.stringify({ user_id: id, email, full_name: `Test ${role}`, role, factor_id: randomUUID() }) }));
  return { id, email };
}
export async function sessionFor(userId: string) {
  const token = newToken();
  must(await rpc("staff_start_session", { p_user: userId, p_token_hash: sha256(token), p_ttl_seconds: 3600, p_ip: "test", p_user_agent: "test" }));
  return token;
}

export const SETTINGS = {
  legal_name: "Made Up Traders", trade_name: null, address: "1 Test Road", city: "Thane", state_code: "27", postal_code: "400001", email: "accounts@example.test", phone: null, website: null,
  gst_registered: true, gstin: "27AAPFU0939F1ZV", pan: null, lut_number: null, signatory: null, invoice_prefix: "", default_terms: "Pay on time.", default_due_days: 15, services: [],
};
export async function setSettings(actor: string, over: Record<string, unknown> = {}) {
  const [row] = (await rest("acc_settings?select=version")).body as { version: number }[];
  must(await rpc("acc_save_settings", { p_actor: actor, p_version: row!.version, p_data: { ...SETTINGS, ...over } }));
}

export const CLIENT = {
  name: "Example Bakery", contact_name: "Someone", email: "client@example.test", phone: null, address: "2 Sample Street", city: "Pune", state_code: "27", postal_code: "411001", country: "IN",
  gstin: null, sez: false, currency: "INR", due_days: 15, notes: null,
};
export async function makeClient(actor: string, over: Record<string, unknown> = {}) {
  return must(await rpc("acc_save_client", { p_actor: actor, p_id: null, p_version: null, p_data: { ...CLIENT, name: `Client ${randomUUID().slice(0, 8)}`, ...over } })).body as string;
}

export const LINE: LineInput = { description: "Made-up service", sac: "9983", qtyMilli: 1000, unitPrice: 1000000, discount: null, gstBps: 1800 };
export function draftData(client: string, over: Record<string, unknown> = {}, lines: LineInput[] = [LINE], mode: TaxMode = "intra") {
  const { lines: computed, ...totals } = computeDocument(lines, mode);
  return {
    kind: "invoice", client_id: client, currency: "INR", fx_micro: 1_000_000, place_of_supply: "27", pay_igst: false, tax_mode: mode, lines: computed, ...totals, total_inr: totals.total,
    due_days: 15, reference: null, notes: null, terms: null, source_id: null, ...over,
  };
}
export const saveDraft = (actor: string, data: object, id: string | null = null, version: number | null = null) => rpc("acc_save_draft", { p_actor: actor, p_id: id, p_version: version, p_data: data });
export async function makeDraft(actor: string, client: string, over: Record<string, unknown> = {}) {
  return must(await saveDraft(actor, draftData(client, over))).body as { id: string; version: number };
}
/** Issue with the versions as they are now, like the server does after re-checking. */
export async function issue(actor: string, id: string, over: Record<string, unknown> = {}) {
  const [doc] = (await rest(`acc_documents?id=eq.${id}&select=version,acc_clients(version)`)).body as { version: number; acc_clients: { version: number } }[];
  const [set] = (await rest("acc_settings?select=version")).body as { version: number }[];
  return rpc("acc_issue", { p_actor: actor, p_id: id, p_version: doc!.version, p_client_version: doc!.acc_clients.version, p_settings_version: set!.version, ...over });
}
export const getDoc = async (id: string) => (await rest(`acc_documents?id=eq.${id}&select=*`)).body[0];

/** An issued invoice: ₹10,000 + 18% GST = ₹11,800 unless told otherwise. */
export async function makeInvoice(actor: string, client: string, over: Record<string, unknown> = {}, lines?: LineInput[], mode?: TaxMode) {
  const { id } = must(await saveDraft(actor, draftData(client, over, lines, mode))).body as { id: string };
  must(await issue(actor, id));
  return id;
}
/** What the list pages read: the document with its balance and status. */
export const getRow = async (id: string) => (await rest(`acc_document_rows?id=eq.${id}&select=*`)).body[0];
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export type Split = { invoice: string; amount: number; tds?: number };
export const paymentData = (client: string, amount: number, lines: Split[], over: Record<string, unknown> = {}) => ({
  client_id: client, currency: "INR", amount, paid_on: today(), method: "bank_transfer", reference: "UTR-1", notes: null, bank_inr: amount, charge_inr: 0, lines: lines.map((l) => ({ tds: 0, ...l })), ...over,
});
export const pay = (actor: string, client: string, amount: number, lines: Split[], over: Record<string, unknown> = {}, id: string = randomUUID()) => rpc("acc_save_payment", { p_actor: actor, p_id: id, p_data: paymentData(client, amount, lines, over) });
export async function makePayment(actor: string, client: string, amount: number, lines: Split[], over: Record<string, unknown> = {}) {
  const id = randomUUID();
  must(await pay(actor, client, amount, lines, over, id));
  return id;
}
export const refund = (actor: string, client: string, amount: number, id: string = randomUUID()) =>
  rpc("acc_save_refund", { p_actor: actor, p_id: id, p_data: { client_id: client, currency: "INR", amount, paid_on: today(), method: "bank_transfer", reference: null, notes: null, bank_inr: amount, charge_inr: 0 } });

/** Credit note draft for the whole or part (paise before GST) of each invoice line. */
export async function creditDraft(actor: string, invoice: string, parts?: number[], over: Record<string, unknown> = {}) {
  const inv = await getDoc(invoice);
  const typed = (parts ?? inv.lines.map((l: { taxable: number }) => l.taxable)).flatMap((unitPrice: number, of: number) => (unitPrice ? [{ ...inv.lines[of], qtyMilli: 1000, unitPrice, discount: null, of }] : []));
  const { lines, ...totals } = computeDocument(typed, inv.tax_mode);
  return saveDraft(actor, {
    kind: "credit_note", against_id: invoice, reason: "Made-up reason", client_id: inv.client_id, currency: inv.currency, fx_micro: inv.fx_micro, place_of_supply: inv.place_of_supply, pay_igst: inv.pay_igst, tax_mode: inv.tax_mode,
    lines: lines.map((l, i) => ({ ...l, of: typed[i].of })), ...totals, total_inr: Math.round((totals.total * inv.fx_micro) / 1e6), due_days: 0, reference: null, notes: null, terms: null, ...over,
  });
}
export async function makeCredit(actor: string, invoice: string, parts?: number[]) {
  const { id } = must(await creditDraft(actor, invoice, parts)).body as { id: string };
  must(await issue(actor, id));
  return id;
}

// ── Expenses and recurring invoices ────────────────────────────────────────

export const VENDOR = { name: "Example Hosting", contact_name: null, email: null, phone: null, address: null, city: null, state_code: "27", postal_code: null, country: "IN", gstin: null, notes: null };
export async function makeVendor(actor: string, over: Record<string, unknown> = {}) {
  return must(await rpc("acc_save_vendor", { p_actor: actor, p_id: null, p_version: null, p_data: { ...VENDOR, name: `Vendor ${randomUUID().slice(0, 8)}`, ...over } })).body as string;
}
/** A bill of ₹1,000 + 18% GST = ₹1,180 unless told otherwise. */
export const billData = (over: Record<string, unknown> = {}) => ({
  vendor_id: null, category: "software", bill_number: null, bill_date: today(), due_date: today(), description: "Made-up hosting", currency: "INR", amount: 100000, cgst: 9000, sgst: 9000, igst: 0, total: 118000, total_inr: 118000,
  claim: false, reverse_charge: false, notes: null, ...over,
});
export const saveBill = (actor: string, data: object, id: string = randomUUID(), version: number | null = null, paid: object | null = null) => rpc("acc_save_bill", { p_actor: actor, p_id: id, p_version: version, p_data: data, p_paid: paid });
export async function makeBill(actor: string, over: Record<string, unknown> = {}, paid: object | null = null) {
  const id = randomUUID();
  must(await saveBill(actor, billData(over), id, null, paid));
  return id;
}
export const billPayment = (amount: number, over: Record<string, unknown> = {}) => ({ id: randomUUID(), paid_on: today(), method: "bank_transfer", reference: null, amount, bank_inr: amount, notes: null, ...over });
export const payBill = (actor: string, bill: string, amount: number, over: Record<string, unknown> = {}) => rpc("acc_pay_bill", { p_actor: actor, p_bill: bill, p_data: billPayment(amount, over) });
export const getBillRow = async (id: string) => (await rest(`acc_bill_rows?id=eq.${id}&select=*`)).body[0];

export async function recurringData(client: string, over: Record<string, unknown> = {}) {
  const { kind, source_id, ...d } = draftData(client);
  void kind, source_id;
  return { ...d, every: "month", start_on: today(), end_on: null, ...over };
}
export const saveRecurring = (actor: string, data: object, id: string | null = null, version: number | null = null) => rpc("acc_save_recurring", { p_actor: actor, p_id: id, p_version: version, p_data: data });
