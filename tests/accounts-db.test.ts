/** Accounts rules the database itself enforces (supabase/migrations/0005_accounts.sql). Needs a local Supabase. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { CLIENT, draftData, getDoc, issue, makeClient, makeDraft, makeStaff, saveDraft, setSettings, SETTINGS } from "./helpers/accounts-fixtures";
import { createUser, hasLocalSupabase, memberToken, newEmail, PUBLIC_KEY, rest, rpc, takeTurns, TEST_URL, testEnv } from "./helpers/local-supabase";
import type { Role } from "@/lib/staff/roles";

const TABLES = ["acc_settings", "acc_bank", "acc_clients", "acc_documents", "acc_counters", "acc_emails", "acc_notices"];
const who = {} as Record<Role, string>;
let client = "";
const pdfFor = (id: string) => ({ p_id: id, p_path: `documents/${id}.pdf`, p_sha256: "a".repeat(64) });

takeTurns();

describe.skipIf(!hasLocalSupabase)("accounts database rules", { concurrent: true, timeout: 20_000 }, () => {
  beforeAll(async () => {
    for (const r of ["owner", "admin", "accounts", "viewer"] as const) who[r] = (await makeStaff(r)).id;
    await setSettings(who.owner);
    client = await makeClient(who.accounts);
  });

  it("hides every table, function and file from the public key and AI Lab members", async () => {
    const email = newEmail("member");
    await createUser(email);
    const token = await memberToken(email);
    for (const t of [PUBLIC_KEY, token]) {
      for (const table of TABLES) {
        expect([401, 403], table).toContain((await rest(`${table}?select=*&limit=1`, {}, PUBLIC_KEY, t)).status);
        expect([401, 403], table).toContain((await rest(table, { method: "POST", body: "{}" }, PUBLIC_KEY, t)).status);
      }
      expect([401, 403, 404]).toContain((await rpc("acc_save_client", { p_actor: who.owner, p_id: null, p_version: null, p_data: CLIENT }, PUBLIC_KEY, t)).status);
      const list = await fetch(`${TEST_URL}/storage/v1/object/list/accounts`, { method: "POST", headers: { apikey: PUBLIC_KEY, Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: '{"prefix":""}' });
      expect(list.ok ? await list.json() : []).toEqual([]);
      const put = await fetch(`${TEST_URL}/storage/v1/object/accounts/x.pdf`, { method: "POST", headers: { apikey: PUBLIC_KEY, Authorization: `Bearer ${t}`, "Content-Type": "application/pdf" }, body: "%PDF" });
      expect(put.ok).toBe(false);
    }
    const bucket = await fetch(`${TEST_URL}/storage/v1/bucket/accounts`, { headers: { apikey: testEnv.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${testEnv.SUPABASE_SERVICE_ROLE_KEY}` } });
    expect((await bucket.json()).public).toBe(false);
  });

  it("lets Viewer, Admin and strangers change nothing", async () => {
    const d = await makeDraft(who.accounts, client);
    for (const actor of [who.viewer, who.admin, randomUUID()]) {
      const tries = await Promise.all([
        rpc("acc_save_client", { p_actor: actor, p_id: null, p_version: null, p_data: CLIENT }),
        rpc("acc_archive_client", { p_actor: actor, p_id: client, p_archived: true }),
        rpc("acc_save_settings", { p_actor: actor, p_version: 1, p_data: SETTINGS }),
        rpc("acc_set_logo", { p_actor: actor, p_path: "logo/x.png" }),
        rpc("acc_save_bank", { p_actor: actor, p_version: 1, p_data: {} }),
        saveDraft(actor, draftData(client)),
        rpc("acc_delete_draft", { p_actor: actor, p_id: d.id }),
        issue(actor, d.id),
        rpc("acc_cancel", { p_actor: actor, p_id: d.id, p_reason: "no reason" }),
        rpc("acc_set_pdf", { p_actor: actor, ...pdfFor(d.id) }),
        rpc("acc_email_start", { p_actor: actor, p_request: randomUUID(), p_document: d.id, p_to: "a@example.test", p_cc: null, p_subject: "s", p_body: "b" }),
      ]);
      for (const r of tries) expect(r.body?.message).toBe("NOT_ALLOWED");
    }
  });

  it("gives invoices issued at the same moment different numbers, with no gaps", async () => {
    const drafts = await Promise.all(Array.from({ length: 12 }, () => makeDraft(who.accounts, client)));
    const res = await Promise.all(drafts.map((d) => issue(who.accounts, d.id)));
    expect(res.map((r) => r.status)).toEqual(Array(12).fill(200));
    const numbers = res.map((r) => r.body as string);
    expect(new Set(numbers).size).toBe(12);
    for (const n of numbers) expect(n).toMatch(/^\d{8}-\d{3,4}$/);
    const all = ((await rest("acc_documents?kind=eq.invoice&number=not.is.null&select=seq,fy&order=seq.asc")).body as { seq: number; fy: number }[]).map((r) => r.seq);
    expect(all).toEqual(Array.from({ length: all.length }, (_, i) => i + 1));
  });

  it("numbers by the financial year in India and keeps to 16 characters", async () => {
    const fy = async (d: string) => (await rpc("acc_fy", { p_date: d })).body;
    expect(await Promise.all(["2026-12-31", "2027-03-31", "2027-04-01"].map(fy))).toEqual([2026, 2026, 2027]);
    const num = async (kind: string, prefix: string, seq: number) => (await rpc("acc_number", { p_kind: kind, p_prefix: prefix, p_date: "2026-12-31", p_seq: seq })).body as string;
    expect(await num("invoice", "", 1)).toBe("20261231-001");
    expect(await num("invoice", "LS/", 1234)).toBe("LS/20261231-1234");
    expect(await num("quote", "LS/", 7)).toBe("Q-20261231-007");
    expect(await num("proforma", "LS/", 1234)).toBe("PI-20261231-1234");
    expect((await rpc("acc_save_settings", { p_actor: who.owner, p_version: 999999, p_data: { ...SETTINGS, invoice_prefix: "LONG" } })).ok).toBe(false);
  });

  it("gives drafts no number", async () => {
    const d = await makeDraft(who.accounts, client);
    expect(await getDoc(d.id)).toMatchObject({ status: "draft", number: null, issue_date: null, client_snapshot: null });
  });

  it("locks an issued invoice against every kind of change", async () => {
    const d = await makeDraft(who.accounts, client);
    expect((await issue(who.accounts, d.id)).ok).toBe(true);
    const before = await getDoc(d.id);
    expect((await saveDraft(who.owner, draftData(client, { notes: "changed" }), d.id, before.version)).body.message).toBe("LOCKED");
    expect((await rpc("acc_delete_draft", { p_actor: who.owner, p_id: d.id })).body.message).toBe("LOCKED");
    expect((await issue(who.owner, d.id)).body.message).toBe("LOCKED");
    // Straight at the table with the server's own key.
    for (const patch of [{ total: 1 }, { number: "X-1" }, { status: "draft" }, { lines: [] }, { client_snapshot: {} }, { issue_date: "2020-01-01" }, { notes: "x" }, { client_id: randomUUID() }]) {
      expect((await rest(`acc_documents?id=eq.${d.id}`, { method: "PATCH", body: JSON.stringify(patch) })).ok, JSON.stringify(patch)).toBe(false);
    }
    expect((await rest(`acc_documents?id=eq.${d.id}`, { method: "DELETE" })).ok).toBe(false);
    expect(await getDoc(d.id)).toEqual(before);
  });

  it("keeps the client and company details from the day of issue", async () => {
    const c = await makeClient(who.accounts, { name: "Old Name", address: "Old Address" });
    const d = await makeDraft(who.accounts, c);
    await issue(who.accounts, d.id);
    const [row] = (await rest(`acc_clients?id=eq.${c}&select=version`)).body;
    expect((await rpc("acc_save_client", { p_actor: who.accounts, p_id: c, p_version: row.version, p_data: { ...CLIENT, name: "New Name", address: "New Address" } })).ok).toBe(true);
    const doc = await getDoc(d.id);
    expect(doc.client_snapshot).toMatchObject({ name: "Old Name", address: "Old Address" });
    expect(doc.client_snapshot.notes).toBeUndefined();
    expect(doc.company_snapshot).toMatchObject({ legal_name: "Made Up Traders", gstin: SETTINGS.gstin });
  });

  it("sets the due date from the payment terms", async () => {
    const d = await makeDraft(who.accounts, client, { due_days: 10 });
    await issue(who.accounts, d.id);
    const doc = await getDoc(d.id);
    expect((Date.parse(doc.due_date) - Date.parse(doc.issue_date)) / 86_400_000).toBe(10);
  });

  it("refuses to issue if the draft, client or settings changed after they were checked", async () => {
    const d = await makeDraft(who.accounts, client);
    for (const over of [{ p_version: 99 }, { p_client_version: 99 }, { p_settings_version: 99999 }]) expect((await issue(who.accounts, d.id, over)).body.message).toBe("CHANGED");
    expect((await getDoc(d.id)).status).toBe("draft");
  });

  it("won't let two people overwrite each other's draft", async () => {
    const d = await makeDraft(who.accounts, client);
    const both = await Promise.all([saveDraft(who.accounts, draftData(client, { notes: "a" }), d.id, d.version), saveDraft(who.owner, draftData(client, { notes: "b" }), d.id, d.version)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)!.body.message).toBe("CHANGED");
  });

  it("refuses totals that don't add up", async () => {
    expect((await saveDraft(who.accounts, draftData(client, { total: 5 }))).ok).toBe(false);
    expect((await saveDraft(who.accounts, { ...draftData(client), cgst: 1 })).ok).toBe(false);
    expect((await saveDraft(who.accounts, { ...draftData(client), lines: [] })).ok).toBe(false);
    expect((await saveDraft(who.accounts, { ...draftData(client), lines: [{ ...draftData(client).lines[0]!, total: 7 }] })).ok).toBe(false);
  });

  it("cancels with a reason, once, and keeps the number", async () => {
    const d = await makeDraft(who.accounts, client);
    expect((await rpc("acc_cancel", { p_actor: who.accounts, p_id: d.id, p_reason: "It was a draft" })).body.message).toBe("NOT_ISSUED");
    const number = (await issue(who.accounts, d.id)).body;
    expect((await rpc("acc_cancel", { p_actor: who.accounts, p_id: d.id, p_reason: " " })).body.message).toBe("REASON_NEEDED");
    expect((await rpc("acc_cancel", { p_actor: who.accounts, p_id: d.id, p_reason: "Wrong client" })).ok).toBe(true);
    expect(await getDoc(d.id)).toMatchObject({ status: "cancelled", number, cancel_reason: "Wrong client" });
    expect((await rpc("acc_cancel", { p_actor: who.accounts, p_id: d.id, p_reason: "Again" })).body.message).toBe("NOT_ISSUED");
    expect((await rest(`acc_documents?id=eq.${d.id}`, { method: "PATCH", body: JSON.stringify({ status: "issued" }) })).ok).toBe(false);
  });

  it("saves one PDF per issued document, and one more for its cancelled copy", async () => {
    const d = await makeDraft(who.accounts, client);
    const set = (path = `documents/${d.id}.pdf`) => rpc("acc_set_pdf", { p_actor: who.accounts, p_id: d.id, p_path: path, p_sha256: "b".repeat(64) });
    expect((await set()).body.message).toBe("NOT_ISSUED");
    await issue(who.accounts, d.id);
    expect((await set()).ok).toBe(true);
    expect((await set("documents/other.pdf")).body.message).toBe("PDF_EXISTS");
    await rpc("acc_cancel", { p_actor: who.accounts, p_id: d.id, p_reason: "Wrong amount" });
    expect((await set("documents/cancelled.pdf")).ok).toBe(true);
    expect(await getDoc(d.id)).toMatchObject({ pdf_path: `documents/${d.id}.pdf`, cancelled_pdf_path: "documents/cancelled.pdf" });
  });

  it("won't file an uncancelled PDF as the cancelled copy", async () => {
    const d = await makeDraft(who.accounts, client);
    await issue(who.accounts, d.id);
    await rpc("acc_cancel", { p_actor: who.accounts, p_id: d.id, p_reason: "Wrong amount" });
    expect((await rpc("acc_set_pdf", { p_actor: who.accounts, ...pdfFor(d.id), p_status: "issued" })).body.message).toBe("CHANGED");
  });

  it("won't issue an export invoice without an LUT number, or a no-GST one while registered", async () => {
    const lut = (await saveDraft(who.accounts, draftData(client, {}, undefined, "export_lut"))).body;
    expect((await issue(who.accounts, lut.id)).body.message).toBe("LUT_MISSING");
    const none = (await saveDraft(who.accounts, draftData(client, {}, undefined, "none"))).body;
    expect((await issue(who.accounts, none.id)).body.message).toBe("CHANGED");
  });

  it("turns an issued quote into one invoice only", async () => {
    const q = await makeDraft(who.accounts, client, { kind: "quote" });
    expect((await saveDraft(who.accounts, draftData(client, { source_id: q.id }))).body.message).toBe("SOURCE_NOT_ISSUED");
    expect((await issue(who.accounts, q.id)).body).toMatch(/^Q-/);
    const both = await Promise.all([saveDraft(who.accounts, draftData(client, { source_id: q.id })), saveDraft(who.accounts, draftData(client, { source_id: q.id }))]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)!.body.message).toBe("ALREADY_CONVERTED");
  });

  it("lets only an owner change bank details, logs it and tells the other owners", async () => {
    const other = (await makeStaff("owner")).id;
    const last4 = String(Math.floor(1000 + Math.random() * 9000));
    const bank = { account_name: "Made Up Traders", bank_name: "Test Bank", account_number: `00001111${last4}`, ifsc: "TEST0000001", branch: null, swift: null, upi: null };
    const [row] = (await rest("acc_bank?select=version")).body;
    expect((await rpc("acc_save_bank", { p_actor: who.accounts, p_version: row.version, p_data: bank })).body.message).toBe("NOT_ALLOWED");
    expect((await rpc("acc_save_bank", { p_actor: who.owner, p_version: row.version, p_data: bank })).ok).toBe(true);
    const notices = (await rest(`acc_notices?for_user=eq.${other}&select=id,message`)).body;
    expect(notices).toHaveLength(1);
    expect((await rest(`acc_notices?for_user=eq.${who.owner}&select=id`)).body).toEqual([]);
    const [log] = (await rest(`staff_activity?action=eq.bank.changed&actor_id=eq.${who.owner}&select=details`)).body;
    expect(JSON.stringify(log.details)).toContain(last4);
    expect(JSON.stringify(log.details)).not.toContain("00001111"); // never the whole number
    await rpc("acc_dismiss_notice", { p_actor: who.owner, p_id: notices[0].id }); // not theirs: no effect
    expect((await rest(`acc_notices?id=eq.${notices[0].id}&select=read_at`)).body[0].read_at).toBeNull();
    await rpc("acc_dismiss_notice", { p_actor: other, p_id: notices[0].id });
    expect((await rest(`acc_notices?id=eq.${notices[0].id}&select=read_at`)).body[0].read_at).not.toBeNull();
  });

  it("sends an email request once, for an issued document with a saved PDF", async () => {
    const d = await makeDraft(who.accounts, client);
    const request = randomUUID();
    const start = () => rpc("acc_email_start", { p_actor: who.accounts, p_request: request, p_document: d.id, p_to: "client@example.test", p_cc: null, p_subject: "Invoice", p_body: "Hello" });
    expect((await start()).body.message).toBe("NOT_ISSUED");
    await issue(who.accounts, d.id);
    expect((await start()).body.message).toBe("PDF_MISSING");
    await rpc("acc_set_pdf", { p_actor: who.accounts, ...pdfFor(d.id) });
    const both = await Promise.all([start(), start()]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)!.body.message).toBe("ALREADY_SENT");
    expect((await rpc("acc_email_finish", { p_actor: who.accounts, p_request: request, p_ok: true, p_provider_id: "x", p_error: null })).ok).toBe(true);
    expect((await rest(`acc_emails?id=eq.${request}&select=status`)).body[0].status).toBe("sent");
  });

  it("logs the life of a document with names", async () => {
    const d = await makeDraft(who.accounts, client);
    const number = (await issue(who.accounts, d.id)).body as string;
    await rpc("acc_cancel", { p_actor: who.owner, p_id: d.id, p_reason: "Test over" });
    const { created_at } = await getDoc(d.id);
    const rows = (await rest(`staff_activity?target=eq.${encodeURIComponent(number)}&created_at=gte.${encodeURIComponent(created_at)}&select=action,actor_name&order=id.asc`)).body;
    expect(rows).toEqual([{ action: "document.issued", actor_name: "Test accounts" }, { action: "document.cancelled", actor_name: "Test owner" }]);
  });

});

// Changes the shared settings, so it runs on its own after the rest.
describe.skipIf(!hasLocalSupabase)("issuing needs complete settings", () => {
  it("refuses until the company details are filled in", async () => {
    const d = await makeDraft(who.accounts, client);
    for (const missing of [{ legal_name: null }, { address: null }, { state_code: null, gstin: null, gst_registered: false }, { gst_registered: null, gstin: null }]) {
      await setSettings(who.owner, missing);
      expect((await issue(who.accounts, d.id)).body.message, JSON.stringify(missing)).toBe("SETTINGS_INCOMPLETE");
    }
    await setSettings(who.owner);
    expect((await issue(who.accounts, d.id)).ok).toBe(true);
  });
});
