/** Expenses, vendor bills and recurring drafts: rules the database itself enforces (supabase/migrations/0007_expenses.sql). Needs a local Supabase. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { billData, billPayment, getBillRow, makeBill, makeClient, makeStaff, makeVendor, payBill, recurringData, saveBill, saveRecurring, setSettings, today } from "./helpers/accounts-fixtures";
import { createUser, hasLocalSupabase, memberToken, newEmail, PUBLIC_KEY, rest, rpc, takeTurns } from "./helpers/local-supabase";
import type { Role } from "@/lib/staff/roles";

const who = {} as Record<Role, string>;
const day = (n: number, from = today()) => new Date(Date.parse(from) + n * 864e5).toISOString().slice(0, 10);
const summary = async (from = "2020-04-01", to = "2100-03-31") => (await rest(`rpc/acc_summary?p_from=${from}&p_to=${to}`)).body;
const reverse = (id: string, actor = who.accounts) => rpc("acc_reverse_bill_payment", { p_actor: actor, p_id: id, p_reason: "Made-up mistake" });
const cancel = (id: string, reason = "Made-up mistake", actor = who.accounts) => rpc("acc_cancel_bill", { p_actor: actor, p_id: id, p_reason: reason });
const recurring = async (id: string) => (await rest(`acc_recurring?id=eq.${id}&select=*`)).body[0];
const drafts = async (id: string) => (await rest(`acc_documents?recurring_id=eq.${id}&select=*&order=recurring_on.asc`)).body as Record<string, unknown>[];
const run = () => rpc("acc_make_recurring", {});
/** Move a schedule into the past, as if time had gone by. */
const pretend = (id: string, patch: object) => rest(`acc_recurring?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(patch) });

takeTurns();

describe.skipIf(!hasLocalSupabase)("expenses in the database", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    for (const r of ["owner", "admin", "accounts", "viewer"] as const) who[r] = (await makeStaff(r)).id;
    await setSettings(who.owner);
  });

  it("keeps the new tables and functions away from the public key and AI Lab members", async () => {
    const email = newEmail("ailab");
    await createUser(email);
    const token = await memberToken(email);
    for (const t of [PUBLIC_KEY, token]) {
      for (const table of ["acc_vendors", "acc_bills", "acc_bill_payments", "acc_recurring", "acc_timer", "acc_bill_rows"]) expect((await rest(`${table}?select=*`, {}, PUBLIC_KEY, t)).ok, table).toBe(false);
      for (const [fn, args] of [["acc_make_recurring", {}], ["acc_save_bill", { p_actor: who.owner, p_id: randomUUID(), p_version: null, p_data: billData(), p_paid: null }]] as const) expect((await rpc(fn, args, PUBLIC_KEY, t)).ok, fn).toBe(false);
    }
  });

  it("lets only Owner and Accounts change anything", async () => {
    const bill = await makeBill(who.accounts);
    const client = await makeClient(who.accounts);
    const rec = (await saveRecurring(who.accounts, await recurringData(client, { start_on: day(5) }))).body as string;
    for (const actor of [who.admin, who.viewer, randomUUID()]) {
      const tries = [
        rpc("acc_save_vendor", { p_actor: actor, p_id: null, p_version: null, p_data: { name: "X", country: "IN" } }), saveBill(actor, billData()), payBill(actor, bill, 100), cancel(bill, "Made-up", actor),
        rpc("acc_set_receipt", { p_actor: actor, p_id: bill, p_path: "receipts/x.pdf" }), saveRecurring(actor, await recurringData(client)), rpc("acc_set_recurring", { p_actor: actor, p_id: rec, p_active: false }),
      ];
      for (const r of await Promise.all(tries)) expect(r.body).toMatchObject({ message: "NOT_ALLOWED" });
    }
  });

  it("follows a bill from unpaid to part paid to paid, and back after a reversal", async () => {
    const id = await makeBill(who.accounts, { bill_date: day(-10), due_date: day(-1) });
    expect(await getBillRow(id)).toMatchObject({ state: "overdue", paid: 0, balance: 118000 });
    expect((await payBill(who.accounts, id, 18000)).ok).toBe(true);
    expect(await getBillRow(id)).toMatchObject({ state: "overdue", paid: 18000, balance: 100000 });
    expect((await payBill(who.accounts, id, 100001)).body).toMatchObject({ message: "BILL_TOO_MUCH" });
    const last = billPayment(100000);
    expect((await rpc("acc_pay_bill", { p_actor: who.accounts, p_bill: id, p_data: last })).ok).toBe(true);
    expect(await getBillRow(id)).toMatchObject({ state: "paid", balance: 0 });
    expect((await reverse(last.id)).ok).toBe(true);
    expect((await reverse(last.id)).body).toMatchObject({ message: "ALREADY_REVERSED" });
    expect(await getBillRow(id)).toMatchObject({ balance: 100000 });
  });

  it("never pays a bill twice when two people pay at once, and saves a repeated Save once", async () => {
    const id = await makeBill(who.accounts);
    const both = await Promise.all([payBill(who.accounts, id, 118000), payBill(who.owner, id, 118000)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    const same = randomUUID();
    await saveBill(who.accounts, billData(), same);
    expect((await saveBill(who.accounts, billData(), same)).body).toMatchObject({ message: "ALREADY_SAVED" });
  });

  it("saves an expense that's already paid in one go, or not at all", async () => {
    const id = await makeBill(who.accounts, {}, billPayment(118000, { method: "upi" }));
    expect(await getBillRow(id)).toMatchObject({ state: "paid", paid: 118000 });
    const bad = randomUUID();
    expect((await saveBill(who.accounts, billData(), bad, null, billPayment(118001))).ok).toBe(false);
    expect(await getBillRow(bad)).toBeUndefined();
  });

  it("locks a bill while it has a payment, and for good once cancelled", async () => {
    const id = await makeBill(who.accounts);
    const p = billPayment(1000);
    await rpc("acc_pay_bill", { p_actor: who.accounts, p_bill: id, p_data: p });
    expect((await saveBill(who.accounts, billData({ description: "Changed" }), id, 1)).body).toMatchObject({ message: "BILL_PAID" });
    expect((await cancel(id)).body).toMatchObject({ message: "BILL_PAID" });
    // Even straight in the table, with the website's own key.
    expect((await rest(`acc_bills?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ amount: 1, total: 18001, total_inr: 18001 }) })).body).toMatchObject({ message: "BILL_PAID" });
    expect((await rest(`acc_bills?id=eq.${id}`, { method: "DELETE" })).ok).toBe(false);
    expect((await rest(`acc_bill_payments?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ amount: 1 }) })).body).toMatchObject({ message: "LOCKED" });
    expect((await rest(`acc_bill_payments?id=eq.${p.id}`, { method: "DELETE" })).ok).toBe(false);
    // A receipt can still be added.
    expect((await rpc("acc_set_receipt", { p_actor: who.accounts, p_id: id, p_path: "receipts/a.pdf" })).ok).toBe(true);

    await reverse(p.id);
    const now = await getBillRow(id);
    expect((await saveBill(who.accounts, billData({ description: "Changed" }), id, now.version)).ok).toBe(true);
    expect((await saveBill(who.accounts, billData({ description: "Again" }), id, now.version)).body).toMatchObject({ message: "CHANGED" });
    expect((await cancel(id, "x")).body).toMatchObject({ message: "REASON_NEEDED" });
    expect((await cancel(id)).ok).toBe(true);
    expect(await getBillRow(id)).toMatchObject({ state: "cancelled", balance: 0 });
    expect((await saveBill(who.accounts, billData(), id, now.version + 1)).ok).toBe(false);
    expect((await payBill(who.accounts, id, 100)).ok).toBe(false);
    expect((await rest(`acc_bills?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ status: "active" }) })).body).toMatchObject({ message: "LOCKED" });
  });

  it("refuses the same vendor bill twice in a financial year, unless the first was cancelled", async () => {
    const vendor = await makeVendor(who.accounts);
    const first = await makeBill(who.accounts, { vendor_id: vendor, bill_number: "INV-7" });
    expect((await saveBill(who.accounts, billData({ vendor_id: vendor, bill_number: "inv-7" }))).body).toMatchObject({ message: "SAME_BILL" });
    expect((await saveBill(who.accounts, billData({ vendor_id: await makeVendor(who.accounts), bill_number: "INV-7" }))).ok).toBe(true);
    await cancel(first);
    expect((await saveBill(who.accounts, billData({ vendor_id: vendor, bill_number: "INV-7" }))).ok).toBe(true);
  });

  it("refuses figures that don't add up, and a future date", async () => {
    for (const bad of [{ total: 1 }, { total_inr: 5 }, { cgst: -1, total: 108999, total_inr: 108999 }, { category: "made-up" }, { claim: true, cgst: 0, sgst: 0, total: 100000, total_inr: 100000 }, { due_date: day(-3) }, { currency: "USD" }]) expect((await saveBill(who.accounts, billData(bad))).ok, JSON.stringify(bad)).toBe(false);
    expect((await saveBill(who.accounts, billData({ bill_date: day(2), due_date: day(2) }))).body).toMatchObject({ message: "FUTURE_DATE" });
    expect((await payBill(who.accounts, await makeBill(who.accounts), 100, { paid_on: day(2) })).body).toMatchObject({ message: "FUTURE_DATE" });
  });

  it("keeps a foreign bill's rupees as typed", async () => {
    const id = await makeBill(who.accounts, { currency: "USD", amount: 10000, cgst: 0, sgst: 0, total: 10000, total_inr: 850000 });
    await payBill(who.accounts, id, 4000, { bank_inr: 345000 });
    expect(await getBillRow(id)).toMatchObject({ balance: 6000, balance_inr: 510000 });
  });

  it("adds bills to the overview: expenses by bill date, money out by payment date", async () => {
    const before = await summary();
    const id = await makeBill(who.accounts, { due_date: today() });
    await payBill(who.accounts, id, 18000);
    const gone = await makeBill(who.accounts);
    await cancel(gone);
    const after = await summary();
    expect(after.expenses - before.expenses).toBe(118000);
    expect(after.bills_due - before.bills_due).toBe(100000);
    expect(after.bills_paid - before.bills_paid).toBe(18000);
    const out = (s: { months: { out: number }[] }) => s.months.reduce((n, m) => n + m.out, 0);
    const [y] = [today().slice(0, 4)];
    const fy = Number(y) - (Number(today().slice(5, 7)) < 4 ? 1 : 0);
    const yearBefore = out(await summary(`${fy}-04-01`, `${fy + 1}-03-31`));
    await payBill(who.accounts, id, 1000);
    expect(out(await summary(`${fy}-04-01`, `${fy + 1}-03-31`)) - yearBefore).toBe(1000);
  });

  it("logs who did what", async () => {
    const vendor = await makeVendor(who.accounts, { name: "Logged Vendor" });
    const id = await makeBill(who.accounts, { vendor_id: vendor });
    await payBill(who.accounts, id, 100);
    const log = (await rest(`staff_activity?actor_id=eq.${who.accounts}&target=eq.Logged%20Vendor&select=action`)).body as { action: string }[];
    expect(log.map((l) => l.action).sort()).toEqual(["bill.added", "bill.paid", "vendor.added"]);
  });
});

describe.skipIf(!hasLocalSupabase)("recurring invoices in the database", { timeout: 30_000 }, () => {
  let client = "";
  beforeAll(async () => {
    client = await makeClient(who.accounts);
  });
  const make = async (over: Record<string, unknown> = {}) => (await saveRecurring(who.accounts, await recurringData(client, over))).body as string;

  it("makes one draft on the day, never issued, and none the second time", async () => {
    const id = await make();
    expect(await drafts(id)).toEqual([]);
    expect((await run()).ok).toBe(true);
    const [d, ...more] = await drafts(id);
    expect(more).toEqual([]);
    expect(d).toMatchObject({ kind: "invoice", status: "draft", number: null, client_id: client, total: 1180000, recurring_on: today(), created_by: null });
    await run();
    expect(await drafts(id)).toHaveLength(1);
    expect((await recurring(id)).next_on > today()).toBe(true);
    // Deleting the draft doesn't bring it back.
    await rpc("acc_delete_draft", { p_actor: who.accounts, p_id: d!.id });
    await run();
    expect(await drafts(id)).toEqual([]);
  });

  it("makes each draft once when the timer runs twice at the same moment", async () => {
    const id = await make();
    await Promise.all([run(), run(), run()]);
    expect(await drafts(id)).toHaveLength(1);
  });

  it("catches up after missed days, and keeps month ends", async () => {
    const id = await make();
    await pretend(id, { start_on: "2026-08-31", next_on: "2026-08-31", made: 0, end_on: "2026-12-01" });
    await run();
    expect((await drafts(id)).map((d) => d.recurring_on)).toEqual(["2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30"]);
    expect(await recurring(id)).toMatchObject({ next_on: null, made: 4 }); // finished: the next would be after the end date
  });

  it.each([["quarter", 3], ["year", 12]] as const)("repeats every %s", async (every, months) => {
    const id = await make({ every });
    await run();
    const d = new Date(`${today()}T00:00:00Z`);
    const next = new Date(`${(await recurring(id)).next_on}T00:00:00Z`);
    expect((next.getUTCFullYear() - d.getUTCFullYear()) * 12 + next.getUTCMonth() - d.getUTCMonth()).toBe(months);
  });

  it("stops while paused, and skips the missed ones when resumed", async () => {
    const id = await make();
    const set = (active: boolean) => rpc("acc_set_recurring", { p_actor: who.accounts, p_id: id, p_active: active });
    await set(false);
    await pretend(id, { start_on: "2026-06-15", next_on: "2026-06-15" });
    await run();
    expect(await drafts(id)).toEqual([]);
    await set(true);
    expect((await recurring(id)).next_on >= today()).toBe(true);
    expect((await recurring(id)).next_on.slice(8)).toBe("15");
  });

  it("pauses itself, with a reason, when the client is archived", async () => {
    const own = await makeClient(who.accounts);
    const id = (await saveRecurring(who.accounts, await recurringData(own))).body as string;
    await rpc("acc_archive_client", { p_actor: who.accounts, p_id: own, p_archived: true });
    await run();
    expect(await drafts(id)).toEqual([]);
    expect(await recurring(id)).toMatchObject({ active: false, problem: expect.stringContaining("archived") });
  });

  it("starts today or later, and an edit doesn't repeat what was already made", async () => {
    expect((await saveRecurring(who.accounts, await recurringData(client, { start_on: day(-1) }))).body).toMatchObject({ message: "PAST_START" });
    const id = await make();
    await run();
    const r = await recurring(id);
    expect((await saveRecurring(who.accounts, await recurringData(client, { reference: "PO-9" }), id, r.version)).ok).toBe(true);
    await run();
    expect(await drafts(id)).toHaveLength(1);
    expect(await recurring(id)).toMatchObject({ reference: "PO-9", next_on: r.next_on });
    expect((await saveRecurring(who.accounts, await recurringData(client), id, r.version)).body).toMatchObject({ message: "CHANGED" });
  });

  it("is run by the database's own timer", async () => {
    expect((await rest("rpc/acc_timer_status")).body).toMatchObject({ scheduled: true, ran_at: expect.any(String) });
  });
});
