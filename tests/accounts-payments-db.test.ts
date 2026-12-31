/** Payments, TDS, credit notes and statements: rules the database itself enforces (supabase/migrations/0006_payments.sql). Needs a local Supabase. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { creditDraft, draftData, getDoc, getRow, issue, makeClient, makeCredit, makeDraft, makeInvoice, makePayment, makeStaff, pay, paymentData, refund, saveDraft, setSettings, today, LINE } from "./helpers/accounts-fixtures";
import { createUser, hasLocalSupabase, memberToken, newEmail, PUBLIC_KEY, rest, rpc, takeTurns } from "./helpers/local-supabase";
import type { Role } from "@/lib/staff/roles";

const who = {} as Record<Role, string>;
const newClient = () => makeClient(who.accounts);
const row = getRow;
const credit = async (client: string) => ((await rest(`acc_credits?client_id=eq.${client}&select=unused`)).body as { unused: number }[]).reduce((n, r) => n + r.unused, 0);
const statement = async (client: string, from = "2020-04-01", to = "2100-03-31", currency = "INR") => (await rest(`rpc/acc_statement?p_client=${client}&p_currency=${currency}&p_from=${from}&p_to=${to}`)).body;
const allocations = async (q: string) => (await rest(`acc_allocations?${q}&select=*`)).body as Record<string, unknown>[];
const reverse = (id: string, reason = "Made-up mistake", actor = who.accounts) => rpc("acc_reverse_payment", { p_actor: actor, p_id: id, p_reason: reason });
const useCredit = (invoice: string, amount: number, actor = who.accounts) => rpc("acc_use_credit", { p_actor: actor, p_invoice: invoice, p_amount: amount });
const cancel = (id: string) => rpc("acc_cancel", { p_actor: who.accounts, p_id: id, p_reason: "Made-up mistake" });

takeTurns();

describe.skipIf(!hasLocalSupabase)("payments and credit notes in the database", { concurrent: true, timeout: 30_000 }, () => {
  beforeAll(async () => {
    for (const r of ["owner", "admin", "accounts", "viewer"] as const) who[r] = (await makeStaff(r)).id;
    await setSettings(who.owner);
  });

  it("hides every new table, list and function from the public key and AI Lab members", async () => {
    const email = newEmail("member");
    await createUser(email);
    const token = await memberToken(email);
    for (const t of [PUBLIC_KEY, token]) {
      for (const table of ["acc_payments", "acc_allocations", "acc_statements", "acc_document_rows", "acc_payment_rows", "acc_credits"]) {
        expect([401, 403], table).toContain((await rest(`${table}?select=*&limit=1`, {}, PUBLIC_KEY, t)).status);
        expect((await rest(table, { method: "POST", body: "{}" }, PUBLIC_KEY, t)).ok, table).toBe(false);
      }
      expect([401, 403, 404]).toContain((await rest("rpc/acc_summary?p_from=2026-04-01&p_to=2027-03-31", {}, PUBLIC_KEY, t)).status);
      expect([401, 403, 404]).toContain((await rpc("acc_save_payment", { p_actor: who.owner, p_id: randomUUID(), p_data: {} }, PUBLIC_KEY, t)).status);
    }
  });

  it("lets Viewer, Admin and strangers change nothing", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client);
    const p = await makePayment(who.accounts, client, 100, []);
    for (const actor of [who.viewer, who.admin, randomUUID()]) {
      const tries = await Promise.all([
        pay(actor, client, 100, [{ invoice: inv, amount: 100 }]),
        reverse(p, "no reason", actor),
        useCredit(inv, 100, actor),
        rpc("acc_remove_credit", { p_actor: actor, p_id: randomUUID() }),
        refund(actor, client, 100),
        creditDraft(actor, inv),
        rpc("acc_save_statement", { p_actor: actor, p_id: randomUUID(), p_data: {} }),
      ]);
      for (const r of tries) expect(r.body?.message).toBe("NOT_ALLOWED");
    }
    expect((await row(inv)).balance).toBe(1_180_000);
  });

  it("settles an invoice with money plus TDS, and keeps the two apart", async () => {
    const client = await newClient();
    // ₹1,00,000 + 18% = ₹1,18,000. The client keeps ₹10,000 as TDS and pays ₹1,08,000.
    const inv = await makeInvoice(who.accounts, client, {}, [{ ...LINE, unitPrice: 10_000_000 }]);
    expect(await row(inv)).toMatchObject({ total: 11_800_000, balance: 11_800_000, state: "issued" });
    await makePayment(who.accounts, client, 5_000_000, [{ invoice: inv, amount: 5_000_000, tds: 1_000_000 }]);
    expect(await row(inv)).toMatchObject({ received: 5_000_000, tds: 1_000_000, credited: 0, balance: 5_800_000, state: "part_paid" });
    await makePayment(who.accounts, client, 5_800_000, [{ invoice: inv, amount: 5_800_000 }]);
    expect(await row(inv)).toMatchObject({ received: 10_800_000, tds: 1_000_000, balance: 0, state: "paid" });
    expect((await pay(who.accounts, client, 1, [{ invoice: inv, amount: 1 }])).body.message).toBe("TOO_MUCH");
  });

  it("takes TDS on its own, when the money came earlier", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client);
    await makePayment(who.accounts, client, 1_080_000, [{ invoice: inv, amount: 1_080_000 }]);
    await makePayment(who.accounts, client, 0, [{ invoice: inv, amount: 0, tds: 100_000 }]);
    expect(await row(inv)).toMatchObject({ balance: 0, state: "paid", tds: 100_000 });
    expect((await pay(who.accounts, client, 0, [])).ok).toBe(false); // neither money nor TDS
  });

  it("works out the status from the date and what has been paid", async () => {
    const state = async (kind: string, balance: number, today: string, credited = 0, status = "issued") =>
      (await rpc("acc_state", { p_kind: kind, p_status: status, p_due: "2026-12-31", p_total: 100, p_credited: credited, p_balance: balance, p_today: today })).body;
    expect(await Promise.all([
      state("invoice", 100, "2026-12-31"), state("invoice", 100, "2027-01-01"), state("invoice", 40, "2026-12-31"), state("invoice", 40, "2027-01-01"), state("invoice", 0, "2027-01-01"), state("invoice", 0, "2027-01-01", 100),
      state("quote", 0, "2026-12-31"), state("quote", 0, "2027-01-01"), state("credit_note", 0, "2027-01-01"), state("invoice", 0, "2027-01-01", 0, "draft"), state("invoice", 0, "2027-01-01", 0, "cancelled"),
    ])).toEqual(["issued", "overdue", "part_paid", "overdue", "paid", "credited", "issued", "expired", "issued", "draft", "cancelled"]);
  });

  it("isn't overdue on the due date itself", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client, { due_days: 0 });
    expect((await row(inv)).state).toBe("issued"); // due today
  });

  it("splits one payment across several invoices and keeps what's left as credit", async () => {
    const client = await newClient();
    const [a, b] = await Promise.all([makeInvoice(who.accounts, client), makeInvoice(who.accounts, client)]);
    await makePayment(who.accounts, client, 2_000_000, [{ invoice: a!, amount: 1_180_000 }, { invoice: b!, amount: 500_000 }]);
    expect([(await row(a!)).balance, (await row(b!)).balance, await credit(client)]).toEqual([0, 680_000, 320_000]);
    // Use the credit on the second invoice, but never more than there is, or than is due.
    expect((await useCredit(b!, 320_001)).body.message).toBe("NO_CREDIT");
    expect((await useCredit(a!, 1)).body.message).toBe("TOO_MUCH");
    expect((await useCredit(b!, 320_000)).ok).toBe(true);
    expect([(await row(b!)).balance, await credit(client)]).toEqual([360_000, 0]);
    // And take it off again.
    const [used] = await allocations(`to_invoice=eq.${b}&applied=is.true`);
    expect((await rpc("acc_remove_credit", { p_actor: who.accounts, p_id: used!.id })).ok).toBe(true);
    expect([(await row(b!)).balance, await credit(client)]).toEqual([680_000, 320_000]);
    // The part of a payment typed on the payment itself can only be undone by reversing the payment.
    const [typed] = await allocations(`to_invoice=eq.${a}`);
    expect((await rpc("acc_remove_credit", { p_actor: who.accounts, p_id: typed!.id })).body.message).toBe("NOT_CREDIT");
  });

  it("never settles more than is due when two people save at once", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client);
    const both = await Promise.all(Array.from({ length: 6 }, () => pay(who.accounts, client, 1_000_000, [{ invoice: inv, amount: 1_000_000 }])));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    for (const r of both.filter((x) => !x.ok)) expect(r.body.message).toBe("TOO_MUCH");
    // The same with the client's credit, on two invoices.
    await makePayment(who.accounts, client, 500_000, []);
    const other = await makeInvoice(who.accounts, client);
    const uses = await Promise.all(Array.from({ length: 6 }, () => useCredit(other, 400_000)));
    expect(uses.filter((r) => r.ok)).toHaveLength(1);
    expect(await credit(client)).toBe(100_000);
  });

  it("saves a payment once, even if it is sent twice", async () => {
    const client = await newClient();
    const id = randomUUID();
    const both = await Promise.all([pay(who.accounts, client, 500, [], {}, id), pay(who.accounts, client, 500, [], {}, id)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)!.body.message).toBe("ALREADY_SAVED");
    expect(await credit(client)).toBe(500);
  });

  it("refuses a payment that doesn't add up or belongs elsewhere", async () => {
    const [client, stranger] = await Promise.all([newClient(), newClient()]);
    const [inv, theirs, draft] = await Promise.all([makeInvoice(who.accounts, client), makeInvoice(who.accounts, stranger), makeDraft(who.accounts, client)]);
    const no = async (amount: number, lines: Parameters<typeof pay>[3], over = {}) => {
      const r = await pay(who.accounts, client, amount, lines, over);
      expect(r.ok).toBe(false);
      return r.body.message as string;
    };
    expect(await no(100, [{ invoice: inv, amount: 200 }])).toBe("SPLIT_TOO_MUCH");
    expect(await no(100, [{ invoice: theirs, amount: 100 }])).toBe("NOT_THEIR_INVOICE");
    expect(await no(100, [{ invoice: draft.id, amount: 100 }])).toBe("NOT_THEIR_INVOICE");
    expect(await no(200, [{ invoice: inv, amount: 100 }, { invoice: inv, amount: 100 }])).toBe("SAME_INVOICE");
    expect(await no(100, [], { paid_on: "2099-01-01" })).toBe("FUTURE_DATE");
    await no(-100, []);
    await no(100, [{ invoice: inv, amount: -5 }]);
    await no(100, [], { bank_inr: 90 }); // rupees in are rupees in the bank
    await no(100, [{ invoice: inv, amount: 100 }], { currency: "USD", bank_inr: 8000 });
    expect((await row(inv)).balance).toBe(1_180_000);
  });

  it("can't change or delete a payment, only reverse it with a reason", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client);
    const p = await makePayment(who.accounts, client, 1_180_000, [{ invoice: inv, amount: 1_100_000, tds: 80_000 }]);
    for (const patch of [{ amount: 1 }, { paid_on: "2026-01-01" }, { status: "active", notes: "x" }, { client_id: randomUUID() }]) expect((await rest(`acc_payments?id=eq.${p}`, { method: "PATCH", body: JSON.stringify(patch) })).ok, JSON.stringify(patch)).toBe(false);
    expect((await rest(`acc_payments?id=eq.${p}`, { method: "DELETE" })).ok).toBe(false);
    expect((await rest(`acc_allocations?from_payment=eq.${p}`, { method: "PATCH", body: '{"amount":5}' })).ok).toBe(false);
    expect((await rest(`acc_allocations?from_payment=eq.${p}`, { method: "DELETE" })).ok).toBe(false);
    expect((await reverse(p, " ")).body.message).toBe("REASON_NEEDED");
    expect((await reverse(p)).ok).toBe(true);
    expect((await reverse(p)).body.message).toBe("ALREADY_REVERSED");
    expect(await row(inv)).toMatchObject({ balance: 1_180_000, received: 0, tds: 0, state: "issued" });
    expect(await credit(client)).toBe(0);
    expect((await rest(`acc_payments?id=eq.${p}&select=status,amount,reverse_reason`)).body).toEqual([{ status: "reversed", amount: 1_180_000, reverse_reason: "Made-up mistake" }]);
  });

  it("refunds only unused credit, and won't reverse money that was refunded", async () => {
    const client = await newClient();
    const p = await makePayment(who.accounts, client, 1000, []);
    expect((await refund(who.accounts, client, 1001)).body.message).toBe("NO_CREDIT");
    const id = randomUUID();
    expect((await refund(who.accounts, client, 600, id)).ok).toBe(true);
    expect(await credit(client)).toBe(400);
    expect((await reverse(p)).body.message).toBe("REFUNDED");
    expect((await reverse(id)).ok).toBe(true);
    expect(await credit(client)).toBe(1000);
    expect((await reverse(p)).ok).toBe(true);
  });

  it("credits part of an invoice, then the rest, and never more", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client);
    const cn = await makeCredit(who.accounts, inv, [400_000]);
    const d = await getDoc(cn);
    expect(d).toMatchObject({ status: "issued", total: 472_000, against_id: inv, against_number: (await getDoc(inv)).number, against_date: today(), bank_snapshot: null });
    expect(d.number).toMatch(/^CN-\d{8}-\d{3,4}$/);
    expect(d.number.length).toBeLessThanOrEqual(16);
    expect(await row(inv)).toMatchObject({ credited: 472_000, received: 0, balance: 708_000 });
    const over = (await creditDraft(who.accounts, inv, [600_001])).body;
    expect((await issue(who.accounts, over.id)).body.message).toBe("CREDIT_TOO_MUCH");
    await makeCredit(who.accounts, inv, [600_000]);
    expect(await row(inv)).toMatchObject({ balance: 0, credited: 1_180_000, state: "credited" });
  });

  it("won't credit the same line twice when two people issue at once", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client, {}, [LINE, LINE]);
    const drafts = await Promise.all(Array.from({ length: 4 }, () => creditDraft(who.accounts, inv, [LINE.unitPrice, 0])));
    const res = await Promise.all(drafts.map((d) => issue(who.accounts, d.body.id)));
    expect(res.filter((r) => r.ok)).toHaveLength(1); // the second line still has room, but this one doesn't
    for (const r of res.filter((x) => !x.ok)) expect(r.body.message).toBe("CREDIT_TOO_MUCH");
  });

  it("keeps the credit when the invoice was already paid", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client);
    await makePayment(who.accounts, client, 1_000_000, [{ invoice: inv, amount: 1_000_000 }]);
    const cn = await makeCredit(who.accounts, inv, [500_000]); // ₹5,900 back, ₹1,800 still due
    expect(await row(inv)).toMatchObject({ balance: 0, state: "paid" });
    expect(await credit(client)).toBe(410_000);
    expect((await refund(who.accounts, client, 410_000)).ok).toBe(true);
    expect((await cancel(cn)).body.message).toBe("REFUNDED");
  });

  it("makes a credit note only for an issued invoice, with its own client, currency and GST", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client);
    const draft = await makeDraft(who.accounts, client);
    expect((await creditDraft(who.accounts, draft.id)).body.message).toBe("INVOICE_NOT_ISSUED");
    expect((await creditDraft(who.accounts, inv, undefined, { client_id: await newClient() })).body.message).toBe("CHANGED");
    expect((await creditDraft(who.accounts, inv, undefined, { place_of_supply: "29" })).body.message).toBe("CHANGED");
    expect((await creditDraft(who.accounts, inv, undefined, { reason: null })).ok).toBe(false);
    expect((await saveDraft(who.accounts, draftData(client, { reason: "not a credit note" }))).ok).toBe(false);
    // Cancelled before the draft was issued: too late.
    const cn = (await creditDraft(who.accounts, inv)).body;
    expect((await cancel(inv)).ok).toBe(true);
    expect((await issue(who.accounts, cn.id)).body.message).toBe("INVOICE_NOT_ISSUED");
  });

  it("copies the buyer from the invoice onto the credit note, even if the client changed since", async () => {
    const client = await newClient();
    const inv = await makeInvoice(who.accounts, client);
    const { version, name } = (await rest(`acc_clients?id=eq.${client}&select=version,name`)).body[0];
    expect((await rpc("acc_save_client", { p_actor: who.accounts, p_id: client, p_version: version, p_data: { address: "New Address" } })).ok).toBe(true);
    expect((await getDoc(await makeCredit(who.accounts, inv))).client_snapshot).toMatchObject({ name, address: "2 Sample Street" });
  });

  it("won't cancel an invoice that has payments or credit notes", async () => {
    const client = await newClient();
    const [a, b] = await Promise.all([makeInvoice(who.accounts, client), makeInvoice(who.accounts, client)]);
    const p = await makePayment(who.accounts, client, 500, [{ invoice: a!, amount: 500 }]);
    expect((await cancel(a!)).body.message).toBe("HAS_PAYMENTS");
    await reverse(p);
    expect((await cancel(a!)).ok).toBe(true);
    const cn = await makeCredit(who.accounts, b!, [100]);
    expect((await cancel(b!)).body.message).toBe("HAS_PAYMENTS");
    expect((await cancel(cn)).ok).toBe(true);
    expect((await row(b!)).balance).toBe(1_180_000);
    expect((await cancel(b!)).ok).toBe(true);
    expect((await pay(who.accounts, client, 5, [{ invoice: b!, amount: 5 }])).body.message).toBe("NOT_THEIR_INVOICE");
  });

  it("never ends up with a paid, cancelled invoice when both happen at once", async () => {
    const client = await newClient();
    for (let i = 0; i < 4; i++) {
      const inv = await makeInvoice(who.accounts, client);
      const [c, p] = await Promise.all([cancel(inv), pay(who.accounts, client, 100, [{ invoice: inv, amount: 100 }])]);
      expect([c.ok, p.ok].filter(Boolean)).toHaveLength(1);
    }
  });

  it("keeps rupees and currency apart on a payment from abroad", async () => {
    const client = await makeClient(who.accounts, { country: "US", state_code: null, currency: "USD" });
    const inv = await makeInvoice(who.accounts, client, { currency: "USD", fx_micro: 85_000_000, place_of_supply: null, total_inr: 100_300_000 }, undefined, "export_igst");
    await makePayment(who.accounts, client, 1_180_000, [{ invoice: inv, amount: 1_180_000 }], { currency: "USD", bank_inr: 99_000_000, charge_inr: 500_000 });
    expect(await row(inv)).toMatchObject({ balance: 0, state: "paid" });
    const other = await makeInvoice(who.accounts, client, { currency: "USD", fx_micro: 85_000_000, place_of_supply: null, total_inr: 100_300_000 }, undefined, "export_igst");
    expect((await pay(who.accounts, client, 0, [{ invoice: other, amount: 0, tds: 100 }], { currency: "USD", bank_inr: 0 })).ok).toBe(false); // TDS is only for rupee invoices
  });

  it("writes a statement that agrees with the invoices, whatever happened", async () => {
    const client = await newClient();
    const [a, b] = await Promise.all([makeInvoice(who.accounts, client), makeInvoice(who.accounts, client)]);
    await makePayment(who.accounts, client, 1_500_000, [{ invoice: a!, amount: 1_080_000, tds: 100_000 }, { invoice: b!, amount: 200_000 }]);
    await makeCredit(who.accounts, b!, [100_000]);
    await reverse(await makePayment(who.accounts, client, 700, []));
    await refund(who.accounts, client, 50_000);
    const s = await statement(client);
    expect(s.opening).toBe(0);
    expect(s.rows.map((r: { type: string }) => r.type).sort()).toEqual(["credit_note", "invoice", "invoice", "payment", "refund", "tds"]);
    const due = (await row(a!)).balance + (await row(b!)).balance - (await credit(client));
    expect(s.closing).toBe(due);
    expect(s.rows.at(-1).balance).toBe(due);
    // Seen from tomorrow, it is all in the opening balance.
    const later = await statement(client, "2090-04-01", "2091-03-31");
    expect(later).toMatchObject({ opening: due, closing: due, rows: [] });
  });

  it("logs payments, credits and refunds with names", async () => {
    const client = await newClient();
    const [{ name }] = (await rest(`acc_clients?id=eq.${client}&select=name`)).body;
    const inv = await makeInvoice(who.accounts, client);
    const p = await makePayment(who.accounts, client, 1000, [{ invoice: inv, amount: 400 }]);
    await useCredit(inv, 100);
    await refund(who.owner, client, 50);
    const rows = (await rest(`staff_activity?target=eq.${encodeURIComponent(name)}&action=in.(payment.recorded,credit.used,refund.recorded)&select=action,actor_name,details&order=id.asc`)).body;
    expect(rows.map((r: { action: string; actor_name: string }) => [r.action, r.actor_name])).toEqual([["payment.recorded", "Test accounts"], ["credit.used", "Test accounts"], ["refund.recorded", "Test owner"]]);
    expect(rows[0].details).toMatchObject({ amount: 1000, currency: "INR", invoices: (await getDoc(inv)).number });
    expect(p).toBeTruthy();
  });

  it("emails a saved statement once", async () => {
    const client = await newClient();
    const id = randomUUID();
    const data = { client_id: client, currency: "INR", from_date: "2026-04-01", to_date: "2027-03-31", closing: 0, path: `statements/${id}.pdf`, sha256: "a".repeat(64) };
    expect((await rpc("acc_save_statement", { p_actor: who.accounts, p_id: id, p_data: data })).ok).toBe(true);
    const request = randomUUID();
    const start = () => rpc("acc_email_start", { p_actor: who.accounts, p_request: request, p_document: id, p_to: "client@example.test", p_cc: null, p_subject: "Statement", p_body: "Hello" });
    const both = await Promise.all([start(), start()]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect((await rpc("acc_email_finish", { p_actor: who.accounts, p_request: request, p_ok: true, p_provider_id: "x", p_error: null })).ok).toBe(true);
    expect((await rest(`acc_emails?id=eq.${request}&select=status,statement_id,document_id`)).body).toEqual([{ status: "sent", statement_id: id, document_id: null }]);
    expect((await rest(`acc_statements?id=eq.${id}`, { method: "PATCH", body: '{"closing":5}' })).ok).toBe(false);
  });

  it("refuses impossible payments typed straight into the table", async () => {
    const client = await newClient();
    const { lines: _lines, ...data } = paymentData(client, 100, []);
    for (const over of [{ amount: -1, bank_inr: -1 }, { bank_inr: 5 }, { method: "magic" }]) expect((await rest("acc_payments", { method: "POST", body: JSON.stringify({ id: randomUUID(), kind: "received", ...data, ...over }) })).ok, JSON.stringify(over)).toBe(false);
  });
});

// Reads every document in the database, so it runs on its own after the rest.
describe.skipIf(!hasLocalSupabase)("the dashboard figures", { timeout: 30_000 }, () => {
  const summary = async (from = today(), to = today()) => (await rest(`rpc/acc_summary?p_from=${from}&p_to=${to}`)).body;
  it("moves by exactly what happened, and leaves out what was cancelled or reversed", async () => {
    const before = await summary();
    const client = await newClient();
    const [a, b, gone] = await Promise.all([makeInvoice(who.accounts, client), makeInvoice(who.accounts, client), makeInvoice(who.accounts, client)]);
    await makeDraft(who.accounts, client);
    await cancel(gone!);
    await makePayment(who.accounts, client, 1_500_000, [{ invoice: a!, amount: 1_080_000, tds: 100_000 }]);
    await makeCredit(who.accounts, b!, [500_000]);
    await reverse(await makePayment(who.accounts, client, 999, []));
    await refund(who.accounts, client, 20_000);
    const after = await summary();
    const moved = Object.fromEntries(["invoiced", "credited", "gst", "received", "tds", "refunded", "outstanding", "overdue", "client_credit"].map((k) => [k, after[k] - before[k]]));
    expect(moved).toEqual({ invoiced: 2 * 1_180_000 - 590_000, credited: 590_000, gst: 2 * 180_000 - 90_000, received: 1_500_000, tds: 100_000, refunded: 20_000, outstanding: 590_000, overdue: 0, client_credit: 400_000 });
    expect(after.months).toHaveLength(12);
    expect(after.months[0].month).toMatch(/-04$/);
    const month = (s: typeof after) => s.months.find((m: { month: string }) => m.month === today().slice(0, 7));
    expect([month(after).in - month(before).in, month(after).out - month(before).out]).toEqual([1_500_000, 20_000]);
    // Another period has none of it, but what is owed today stays.
    expect(await summary("2090-04-01", "2091-03-31")).toMatchObject({ invoiced: 0, received: 0, gst: 0, tds: 0, outstanding: after.outstanding });
  });
  it("lists who owes the most first", async () => {
    const client = await newClient();
    await makeInvoice(who.accounts, client, {}, [{ ...LINE, unitPrice: 5_000_000_000 + Math.floor(Math.random() * 1e9) }]);
    const { debtors } = await summary();
    expect(debtors.length).toBeLessThanOrEqual(5);
    expect(debtors.map((d: { amount: number }) => d.amount)).toEqual([...debtors.map((d: { amount: number }) => d.amount)].sort((x: number, y: number) => y - x));
    expect(debtors.some((d: { client_id: string }) => d.client_id === client)).toBe(true);
  });
});
