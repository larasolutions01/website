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
