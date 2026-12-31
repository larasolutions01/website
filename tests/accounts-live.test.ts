/**
 * The Accounts actions and pages for real: signed-in staff, the local database
 * and file store. Only the email service is a stand-in, so nothing is ever sent.
 */
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as a from "@/app/admin/accounts/actions";
import * as spend from "@/app/admin/accounts/expenses/actions";
import * as repeat from "@/app/admin/accounts/recurring/actions";
import { GET as openReceipt, POST as sendReceipt } from "@/app/admin/accounts/expenses/[id]/receipt/route";
import { GET as openCsv } from "@/app/admin/accounts/reports/[name]/csv/route";
import { GET as openPdf } from "@/app/admin/accounts/[kind]/[id]/pdf/route";
import { GET as openStatement } from "@/app/admin/accounts/statements/[id]/pdf/route";
import { SETTINGS, billPayment, draftData, getBillRow, getDoc, getRow, makeBill, makeClient, makeDraft, makeInvoice, makePayment, makeStaff, makeVendor, saveDraft, sessionFor, setSettings, today } from "./helpers/accounts-fixtures";
import { hasLocalSupabase, rest, rpc, takeTurns, TEST_URL, testEnv } from "./helpers/local-supabase";
import type { Role } from "@/lib/staff/roles";

// Each test acts as its own person, even while tests run side by side.
const session = vi.hoisted(() => ({ store: null as unknown as AsyncLocalStorage<string> }));
session.store = new AsyncLocalStorage<string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "lara_staff" && session.store.getStore() ? { name: n, value: session.store.getStore()! } : undefined) }),
  headers: async () => new Headers({ "cf-connecting-ip": randomUUID() }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const token = {} as Record<Role, string>;
const id = {} as Record<Role, string>;
const email = {} as Record<Role, string>;
const sent: { headers: Headers; body: Record<string, unknown> }[] = [];
let emailAnswer: () => Response | Promise<Response> = () => Response.json({ id: "mail-1" });
let client = "";

const form = (o: Record<string, string | Blob>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
/** Run an action as someone. A redirect comes back as { to }. */
const as = <T>(role: Role, run: () => Promise<T>) =>
  session.store.run(token[role], async () => {
    try {
      return (await run()) as T & { to?: string; error?: string; errors?: Record<string, string> };
    } catch (e) {
      const m = /^REDIRECT (.+)$/.exec((e as Error).message);
      if (m) return { to: m[1]! } as T & { to?: string; error?: string; errors?: Record<string, string> };
      throw e;
    }
  });

const rawLine = { description: "Made-up service", sac: "998314", qty: "1", price: "10000", discountKind: "percent", discount: "", gst: "18" };
const rawDoc = (over = {}) => JSON.stringify({ currency: "INR", fx: "", place_of_supply: "", pay_igst: false, due_days: "15", reference: "", notes: "", terms: "", lines: [rawLine], ...over });
const issueNow = async (docId: string, role: Role = "accounts") => as(role, async () => a.issueDocument({}, form({ id: docId, version: String((await getDoc(docId)).version) })));
const PDF = new Blob(["%PDF-1.3 made-up"], { type: "application/pdf" });
const issued = async () => {
  const d = await makeDraft(id.accounts, client);
  await issueNow(d.id);
  return d.id;
};

takeTurns();

describe.skipIf(!hasLocalSupabase)("accounts, end to end", { concurrent: true, timeout: 30_000 }, () => {
  beforeAll(async () => {
    for (const [k, v] of Object.entries(testEnv)) vi.stubEnv(k, v);
    vi.stubEnv("RESEND_API_KEY", "made-up-key");
    vi.stubEnv("EMAIL_FROM", "Test <accounts@example.test>");
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith(TEST_URL)) {
        if (!String(url).startsWith("https://api.resend.com/")) throw new Error(`Unexpected request to ${url}`);
        sent.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
        return emailAnswer();
      }
      return real(url, init);
    });
    await Promise.all((["owner", "admin", "accounts", "viewer"] as const).map(async (r) => {
      const s = await makeStaff(r);
      id[r] = s.id;
      email[r] = s.email;
      token[r] = await sessionFor(s.id);
    }));
    await setSettings(id.owner);
    client = await makeClient(id.accounts);
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("saves a client, then shows what's wrong with a bad one", async () => {
    const good = { name: "New Client", country: "IN", state_code: "27", currency: "INR" };
    const r = await as("accounts", () => a.saveClient({}, form(good)));
    expect(r.to).toMatch(/^\/admin\/accounts\/clients\/[0-9a-f-]{36}$/);
    expect((await as("accounts", () => a.saveClient({}, form({ ...good, name: "" })))).errors?.name).toBeTruthy();
  });

  it("works out the totals itself, whatever the browser sends", async () => {
    const r = await as("accounts", () => a.saveDocument({}, form({ kind: "invoice", client_id: client, doc: rawDoc({ total: 5, lines: [{ ...rawLine, total: 5 }] }) })));
    const docId = r.to!.split("/").pop()!;
    expect(await getDoc(docId)).toMatchObject({ status: "draft", total: 1_180_000, cgst: 90_000, sgst: 90_000, tax_mode: "intra" });
  });

  it("issues a draft, and then refuses to change, delete or issue it again", async () => {
    const d = await makeDraft(id.accounts, client);
    const r = await issueNow(d.id);
    expect(r.error).toBeUndefined();
    const doc = await getDoc(d.id);
    expect(doc.number).toMatch(/^\d{8}-\d{3,}$/);
    const version = String(doc.version);
    expect((await as("accounts", () => a.saveDocument({}, form({ kind: "invoice", id: d.id, version, client_id: client, doc: rawDoc({ notes: "x" }) })))).error).toContain("issued");
    expect((await as("accounts", () => a.deleteDraft({}, form({ id: d.id })))).error).toContain("issued");
    expect((await issueNow(d.id)).error).toContain("issued");
    expect(await getDoc(d.id)).toEqual(doc);
  });

  it("stops and shows the new figures if GST changed since the draft was saved", async () => {
    const c = await makeClient(id.accounts);
    const d = await makeDraft(id.accounts, c, { place_of_supply: "29" }); // saved as same-state, but the place of supply says otherwise
    const r = await issueNow(d.id);
    expect(r.error).toContain("figures");
    expect(await getDoc(d.id)).toMatchObject({ status: "draft", tax_mode: "inter", igst: 180_000, cgst: 0 });
    expect((await issueNow(d.id)).error).toBeUndefined();
  });

  it("says what's missing instead of issuing", async () => {
    const c = await makeClient(id.accounts, { address: null });
    const d = await makeDraft(id.accounts, c);
    expect((await issueNow(d.id)).error).toContain("address");
    expect((await getDoc(d.id)).status).toBe("draft");
  });

  it("turns a quote into an invoice in one click, once", async () => {
    const q = await makeDraft(id.accounts, client, { kind: "quote", reference: "PO-9" });
    await issueNow(q.id);
    const first = await as("accounts", () => a.convertDocument({}, form({ id: q.id })));
    expect(first.to).toMatch(/^\/admin\/accounts\/invoices\//);
    const inv = await getDoc(first.to!.split("/").pop()!);
    expect(inv).toMatchObject({ kind: "invoice", status: "draft", number: null, source_id: q.id, total: 1_180_000, reference: "PO-9" });
    expect((await as("accounts", () => a.convertDocument({}, form({ id: q.id })))).to).toBe(first.to); // opens the same one
  });

  it("stores a PDF privately and opens it through a link that expires", async () => {
    const docId = await issued();
    expect((await as("accounts", () => a.savePdf(form({ id: docId, status: "issued", file: new Blob(["<html>"]) })))).error).toBeTruthy();
    expect(await as("accounts", () => a.savePdf(form({ id: docId, status: "issued", file: PDF })))).toEqual({});
    expect(await as("accounts", () => a.savePdf(form({ id: docId, status: "issued", file: PDF })))).toEqual({}); // already there: fine
    const { pdf_path } = await getDoc(docId);
    expect((await fetch(`${TEST_URL}/storage/v1/object/public/accounts/${pdf_path}`)).ok).toBe(false);

    const open = (role: Role) => as(role, () => openPdf(new Request("http://localhost/x"), { params: Promise.resolve({ kind: "invoices", id: docId }) })) as Promise<Response>;
    const res = await open("viewer");
    expect(res.status).toBe(302);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const link = new URL(res.headers.get("location")!);
    expect(await (await fetch(link.href)).text()).toContain("%PDF-1.3");
    const claims = JSON.parse(Buffer.from(link.searchParams.get("token")!.split(".")[1]!, "base64url").toString());
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(60);
    expect((await open("admin")).status).toBe(403);
    // Once cancelled, the old copy must not open as if it still counted.
    await as("accounts", () => a.cancelDocument({}, form({ id: docId, reason: "Made-up mistake" })));
    expect((await open("viewer")).status).toBe(404);
    expect(await as("accounts", () => a.savePdf(form({ id: docId, status: "cancelled", file: PDF })))).toEqual({});
    expect((await open("viewer")).status).toBe(302);
  });

  it("emails only what was previewed, once, with the PDF attached", async () => {
    const docId = await issued();
    await as("accounts", () => a.savePdf(form({ id: docId, status: "issued", file: PDF })));
    const request = randomUUID();
    const mail = form({ id: docId, request, to: "client@example.test", cc: "", subject: `Subject ${request}`, body: "Hello" });
    expect((await as("accounts", () => a.sendDocument({}, mail))).error).toBeUndefined();
    expect((await as("accounts", () => a.sendDocument({}, mail))).error).toContain("already");
    const mine = sent.filter((s) => s.body.subject === `Subject ${request}`);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.headers.get("idempotency-key")).toBe(request);
    expect(mine[0]!.body).toMatchObject({ to: ["client@example.test"], text: "Hello" });
    const [file] = mine[0]!.body.attachments as { filename: string; content: string }[];
    expect(Buffer.from(file!.content, "base64").toString()).toBe("%PDF-1.3 made-up");
    expect((await rest(`acc_emails?id=eq.${request}&select=status`)).body[0].status).toBe("sent");
    expect((await as("accounts", () => a.sendDocument({}, form({ id: docId, request: randomUUID(), to: "not an email", cc: "", subject: "s", body: "b" })))).errors?.to).toBeTruthy();
  });

  const typed = (over: object = {}) => ({ paid_on: today(), method: "upi", reference: "UTR 9", notes: "", amount: "11,800", bank: "", charge: "", lines: [], ...over });
  const newPayment = (c: string, over: object = {}, request: string = randomUUID()) => as("accounts", () => a.savePayment({}, form({ id: request, client_id: c, currency: "INR", payment: JSON.stringify(typed(over)) })));

  it("records a payment with TDS from what was typed, once, then reverses it", async () => {
    const c = await makeClient(id.accounts);
    const inv = await makeInvoice(id.accounts, c);
    const request = randomUUID();
    const over = { amount: "10,800", lines: [{ invoice: inv, amount: "10,800.00", tds: "1000" }] };
    const r = await newPayment(c, over, request);
    expect(r.to).toBe(`/admin/accounts/payments/${request}`);
    expect(await getRow(inv)).toMatchObject({ state: "paid", received: 1_080_000, tds: 100_000 });
    expect((await newPayment(c, over, request)).to).toBe(r.to); // pressed twice: opens the same one
    expect((await newPayment(c, over)).errors?.[`${inv}.amount`] ?? (await newPayment(c, over)).errors?.lines).toBeTruthy(); // nothing left to pay
    expect((await as("accounts", () => a.reversePayment({}, form({ id: request, reason: "" })))).error).toBeTruthy();
    expect((await as("accounts", () => a.reversePayment({}, form({ id: request, reason: "Typed twice" })))).error).toBeUndefined();
    expect((await getRow(inv)).state).toBe("issued");
  });

  it("keeps extra money as credit, uses it, takes it off and refunds it", async () => {
    const c = await makeClient(id.accounts);
    const inv = await makeInvoice(id.accounts, c);
    expect((await newPayment(c, { amount: "5000" })).to).toBeTruthy();
    expect((await as("accounts", () => a.applyCredit({}, form({ id: inv, amount: "5000.01" })))).error).toContain("credit");
    expect((await as("accounts", () => a.applyCredit({}, form({ id: inv, amount: "x" })))).errors?.amount).toBeTruthy();
    expect((await as("accounts", () => a.applyCredit({}, form({ id: inv, amount: "2000" })))).error).toBeUndefined();
    expect((await getRow(inv)).balance).toBe(980_000);
    const [used] = (await rest(`acc_allocations?to_invoice=eq.${inv}&undone_at=is.null&select=id`)).body;
    expect((await as("accounts", () => a.removeCredit({}, form({ id: used.id })))).error).toBeUndefined();
    const give = (amount: string) => as("accounts", () => a.saveRefund({}, form({ id: randomUUID(), client_id: c, currency: "INR", payment: JSON.stringify(typed({ amount })) })));
    expect((await give("5000.01")).errors?.amount).toBeTruthy();
    expect((await give("5000")).to).toMatch(/^\/admin\/accounts\/payments\//);
  });

  it("drafts, issues and saves a credit note from amounts typed before GST", async () => {
    const c = await makeClient(id.accounts);
    const inv = await makeInvoice(id.accounts, c);
    const save = (credit: object, extra = {}) => as("accounts", () => a.saveCreditNote({}, form({ invoice: inv, credit: JSON.stringify({ reason: "Work not done", notes: "", parts: ["1000"], total: 5, ...credit }), ...extra })));
    expect((await save({ parts: ["10000.01"] })).errors?.["parts.0"]).toBeTruthy();
    const r = await save({});
    expect(r.to).toMatch(/^\/admin\/accounts\/credit-notes\//);
    const cn = r.to!.split("/").pop()!;
    expect(await getDoc(cn)).toMatchObject({ kind: "credit_note", status: "draft", total: 118_000, against_id: inv, reason: "Work not done" });
    expect((await save({ parts: ["2000"] }, { id: cn, version: "1" })).to).toBe(r.to);
    expect((await getDoc(cn)).total).toBe(236_000);
    // The rest of the invoice is credited meanwhile, so this one no longer fits.
    const other = (await save({ parts: ["9000"] })).to!.split("/").pop()!;
    expect((await issueNow(other)).error).toBeUndefined();
    expect((await issueNow(cn)).error).toContain("credit");
    expect((await save({ parts: ["1000"] }, { id: cn, version: "2" })).to).toBe(r.to);
    expect((await issueNow(cn)).error).toBeUndefined();
    expect(await getRow(inv)).toMatchObject({ balance: 0, state: "credited" });
    expect((await as("accounts", () => a.cancelDocument({}, form({ id: inv, reason: "Too late" })))).error).toContain("credit note");
    // It can't be made or changed through the ordinary form.
    expect((await as("accounts", () => a.saveDocument({}, form({ kind: "credit_note", client_id: c, doc: rawDoc() })))).error).toBeTruthy();
  });

  it("saves a statement privately, only if it is still right, and emails it once", async () => {
    const c = await makeClient(id.accounts);
    await makeInvoice(id.accounts, c);
    const save = (closing: string) => as("accounts", () => a.saveStatement({}, form({ client_id: c, currency: "INR", closing, file: PDF })));
    expect((await save("1")).error).toContain("changed");
    const r = await save("1180000");
    expect(r.to).toMatch(/^\/admin\/accounts\/statements\/[0-9a-f-]{36}\/send$/);
    const st = r.to!.split("/").at(-2)!;
    const open = (role: Role) => as(role, () => openStatement(new Request("http://localhost/x"), { params: Promise.resolve({ id: st }) })) as Promise<Response>;
    const res = await open("viewer");
    expect(res.status).toBe(302);
    expect(await (await fetch(res.headers.get("location")!)).text()).toContain("%PDF-1.3");
    expect((await open("admin")).status).toBe(403);
    const request = randomUUID();
    const mail = form({ id: st, request, to: "client@example.test", cc: "", subject: `Subject ${request}`, body: "Hello" });
    expect((await as("accounts", () => a.sendDocument({}, mail))).error).toBeUndefined();
    expect((await as("accounts", () => a.sendDocument({}, mail))).error).toContain("already");
    const mine = sent.filter((s) => s.body.subject === `Subject ${request}`);
    expect(mine).toHaveLength(1);
    expect((mine[0]!.body.attachments as { filename: string }[])[0]!.filename).toMatch(/^statement-.*\.pdf$/);
  });

  // ── Expenses, receipts, recurring invoices and reports ──

  const rawBill = (over = {}) => JSON.stringify({ vendor_id: "", category: "software", bill_number: "", bill_date: today(), due_date: "", description: "Made-up hosting", currency: "INR", amount: "1000", cgst: "90", sgst: "90", igst: "", total_inr: "", claim: false, reverse_charge: false, notes: "", paid: false, paid_on: "", method: "", reference: "", ...over });
  const newBill = (over = {}, billId = randomUUID()) => as("accounts", () => spend.saveBill({}, form({ id: billId, bill: rawBill(over) })));

  it("adds a vendor and their bill, pays it in two parts, then reverses one", async () => {
    const vendor = (await as("accounts", () => spend.saveVendor({}, form({ name: "Host Co", country: "IN", state_code: "27", gstin: "27AAPFU0939F1ZV" })))).to!.split("/").pop()!;
    const bill = (await newBill({ vendor_id: vendor, bill_number: "H-1", claim: true, total: 5 })).to!.split("/").pop()!;
    expect(await getBillRow(bill)).toMatchObject({ vendor: "Host Co", total: 118000, claim: true, state: "unpaid" });
    const payIt = (amount: string) => as("accounts", () => spend.payBill({}, form({ id: randomUUID(), bill, payment: JSON.stringify({ paid_on: today(), method: "upi", reference: "", notes: "", amount, bank: "" }) })));
    expect((await payIt("180")).error).toBeUndefined();
    expect((await payIt("1000.01")).errors?.amount).toContain("1,000.00");
    expect((await payIt("1000")).error).toBeUndefined();
    expect(await getBillRow(bill)).toMatchObject({ state: "paid" });
    expect((await as("accounts", () => spend.cancelBill({}, form({ id: bill, reason: "Made-up" })))).error).toContain("payment");
    const [p] = (await rest(`acc_bill_payments?bill_id=eq.${bill}&select=id&order=amount.asc`)).body;
    expect((await as("accounts", () => spend.reverseBillPayment({}, form({ id: p.id, reason: "Made-up" })))).error).toBeUndefined();
    expect(await getBillRow(bill)).toMatchObject({ balance: 18000 });
    expect((await newBill({ vendor_id: vendor, bill_number: "h-1" })).error).toContain("already saved");
  });

  it("saves an expense without a vendor only if it's paid, and lets it be corrected after a reversal", async () => {
    expect((await newBill()).errors?.vendor_id).toBeTruthy();
    const bill = randomUUID();
    const paid = { paid: true, paid_on: today(), method: "cash" };
    await newBill(paid, bill);
    expect((await newBill(paid, bill)).to).toBe(`/admin/accounts/expenses/${bill}`); // pressed twice: saved once
    expect(await getBillRow(bill)).toMatchObject({ state: "paid", vendor_id: null });
    const [p] = (await rest(`acc_bill_payments?bill_id=eq.${bill}&select=id`)).body;
    await as("accounts", () => spend.reverseBillPayment({}, form({ id: p.id, reason: "Wrong amount" })));
    const edit = async (over = {}) => as("accounts", async () => spend.saveBill({}, form({ id: bill, version: String((await getBillRow(bill)).version), bill: rawBill(over) })));
    expect((await edit({ amount: "500", cgst: "45", sgst: "45" })).to).toBeTruthy();
    expect(await getBillRow(bill)).toMatchObject({ total: 59000 });
  });

  const receiptOf = (bill: string) => ({ params: Promise.resolve({ id: bill }) });
  const upload = (role: Role, bill: string, body: BodyInit, headers = {}) => as(role, () => sendReceipt(new Request("http://localhost/x", { method: "POST", body, headers }), receiptOf(bill)));
  it("keeps receipts private: only staff can open one, through a link that expires", async () => {
    const bill = await makeBill(id.accounts, {}, billPayment(118000));
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    expect((await as("viewer", () => openReceipt(new Request("http://localhost/x"), receiptOf(bill)))).status).toBe(404);
    expect((await upload("viewer", bill, PDF)).status).toBe(403);
    expect((await upload("admin", bill, PDF)).status).toBe(403);
    expect((await upload("accounts", bill, PDF, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await upload("accounts", bill, "<script>alert(1)</script>", { "content-type": "application/pdf" })).status).toBe(415);
    expect((await upload("accounts", bill, new Uint8Array(5 * 1024 * 1024 + 1).fill(37))).status).toBe(413);
    expect((await getBillRow(bill)).receipt_path).toBeNull();
    expect((await upload("accounts", bill, jpg)).status).toBe(200);
    const open = await as("viewer", () => openReceipt(new Request("http://localhost/x"), receiptOf(bill)));
    expect(open.status).toBe(302);
    const file = await fetch(open.headers.get("location")!);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(jpg);
    expect(file.headers.get("content-type")).toBe("image/jpeg");
    const path = (await getBillRow(bill)).receipt_path;
    for (const url of [`${TEST_URL}/storage/v1/object/public/accounts/${path}`, `${TEST_URL}/storage/v1/object/accounts/${path}`]) expect((await fetch(url)).ok).toBe(false);
  });

  it("sets up a recurring invoice, makes its draft, and leaves issuing to a person", async () => {
    const own = await makeClient(id.accounts);
    const f = (over = {}) => form({ client_id: own, doc: rawDoc(), every: "month", start_on: today(), end_on: "", ...over });
    expect((await as("accounts", () => repeat.saveRecurring({}, f({ start_on: "2026-01-01", doc: rawDoc({ due_days: "x" }) })))).errors).toMatchObject({ start_on: expect.any(String), due_days: expect.any(String) });
    const rec = (await as("accounts", () => repeat.saveRecurring({}, f()))).to!.split("/").pop()!;
    await rpc("acc_make_recurring", {});
    const made = (await rest(`acc_documents?recurring_id=eq.${rec}&select=id,status,number,total`)).body;
    expect(made).toMatchObject([{ status: "draft", number: null, total: 1_180_000 }]);
    const emails = (await rest(`acc_emails?document_id=eq.${made[0].id}&select=id`)).body;
    expect(emails).toEqual([]);
    expect((await issueNow(made[0].id)).error).toBeUndefined();
    expect((await as("accounts", () => repeat.setRecurring({}, form({ id: rec, active: "no" })))).done).toContain("Paused");
  });

  it("gives a Viewer every report as a CSV, and nobody else", async () => {
    await makeInvoice(id.accounts, client);
    await makeBill(id.accounts, { vendor_id: await makeVendor(id.accounts, { name: "=cmd|calc" }) });
    const csv = (role: Role, name: string) => as(role, () => openCsv(new Request("http://localhost/x?part=all"), { params: Promise.resolve({ name }) }));
    for (const name of ["overdue", "sales", "expenses", "gst", "profit"]) {
      const r = await csv("viewer", name);
      expect(r.status, name).toBe(200);
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="lara-[a-z]+-[\d-]+(to-[\d-]+)?\.csv"$/);
      const body = await r.text();
      expect(body.split("\r\n").length, name).toBeGreaterThan(5);
      expect(body).not.toMatch(/(^|,)=cmd/m);
    }
    expect((await csv("viewer", "made-up")).status).toBe(404);
    expect((await csv("admin", "gst")).status).toBe(403);
  });

  it("lets Viewer and Admin run no action at all", async () => {
    const d = await makeDraft(id.accounts, client);
    await makePayment(id.accounts, client, 100, []);
    const f = form({ id: d.id, version: "1", kind: "invoice", client_id: client, doc: rawDoc(), reason: "reason", status: "issued", file: PDF, request: randomUUID(), to: "a@example.test", subject: "s", body: "b", name: "x", payment: JSON.stringify(typed()), credit: "{}", currency: "INR", closing: "0", amount: "1", invoice: d.id, password: "made-up-password-1", notice: "1" });
    const [bill, vendor] = [await makeBill(id.accounts), await makeVendor(id.accounts)];
    for (const [k, v] of Object.entries({ bill, vendor_id: vendor, every: "month", start_on: today(), country: "IN", archived: "yes", active: "no" })) f.set(k, v);
    const all = Object.entries({ ...a, ...spend, ...repeat }).filter(([, v]) => typeof v === "function") as [string, (...args: unknown[]) => Promise<unknown>][];
    expect(all.length).toBeGreaterThanOrEqual(28);
    for (const [name, run] of all) {
      const call = () => (run.length === 1 ? run(f) : run({}, f));
      expect((await as("viewer", call) as { to?: string }).to, name).toBe("/admin/accounts");
      expect((await as("admin", call) as { to?: string }).to, name).toBe("/admin");
    }
    expect((await getDoc(d.id)).status).toBe("draft");
  });
});

// These change the one shared settings or bank row, so they run in turn, after the rest.
describe.skipIf(!hasLocalSupabase)("shared settings", { timeout: 30_000 }, () => {
  beforeAll(() => {
    for (const [k, v] of Object.entries(testEnv)) vi.stubEnv(k, v);
  });
  const version = async (table: string) => String((await rest(`${table}?select=version`)).body[0].version);
  const bank = async (password: string, account = "0000111133334444") => form({ version: await version("acc_bank"), account_name: "Made Up", bank_name: "Test Bank", account_number: account, ifsc: "TEST0000001", password });

  it("changes bank details only for an owner who enters their password again", async () => {
    const account = `9999${Date.now()}`;
    expect((await as("accounts", async () => a.saveBank({}, await bank("made-up-password-1")))).to).toBe("/admin/accounts");
    expect((await as("owner", async () => a.saveBank({}, await bank("wrong", account)))).errors?.password).toBeTruthy();
    expect((await as("owner", async () => a.saveBank({}, await bank("", account)))).errors?.password).toBeTruthy();
    expect((await rest("acc_bank?select=account_number")).body[0].account_number).not.toBe(account);
    expect((await rest(`staff_activity?action=eq.bank.refused&target=eq.${email.owner}&select=id`)).body.length).toBeGreaterThan(0);
    expect((await as("owner", async () => a.saveBank({}, await bank("made-up-password-1", account)))).error).toBeUndefined();
    expect((await rest("acc_bank?select=account_number")).body[0].account_number).toBe(account);
  });

  it("won't overwrite settings someone else just changed", async () => {
    const text = Object.fromEntries(Object.entries(SETTINGS).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    const f = async (v: string) => form({ ...text, gst_registered: "yes", services: "[]", version: v, phone: String(Date.now()) });
    const now = await version("acc_settings");
    expect((await as("accounts", async () => a.saveSettings({}, await f(now)))).error).toBeUndefined();
    expect((await as("accounts", async () => a.saveSettings({}, await f(now)))).error).toContain("changed");
    await setSettings(id.owner);
  });

  it("makes every report agree with the overview", async () => {
    const { loadReport } = await import("@/lib/server/accounts/reports");
    const { getSummary } = await import("@/lib/server/accounts/store");
    const { readPeriod } = await import("@/lib/accounts/periods");
    const period = readPeriod({});
    const [sums, sales, spending, gst, overdue] = await Promise.all([getSummary(period), loadReport("sales", period), loadReport("expenses", period), loadReport("gst", period), loadReport("overdue", period)]);
    const last = (r: typeof sales, i: number) => r.tables[i]!.total!.at(-1);
    expect(sums.invoiced).toBeGreaterThan(0);
    expect(last(sales, 0)).toBe(sums.invoiced);
    expect(last(sales, 1)).toBe(sums.invoiced);
    expect(sales.tables[0]!.total!.slice(2, 5).reduce((n: number, v) => n + Number(v), 0)).toBe(sums.gst);
    expect(gst.tables[0]!.rows[0]!.cells.at(-1)).toBe(sums.gst);
    expect(last(spending, 1)).toBe(sums.expenses);
    expect(last(overdue, 2)).toBe(sums.outstanding);
    expect(overdue.tables[2]!.rows.length).toBe(sums.outstanding_count);
  });

  it("reads past Supabase's limit of 1,000 rows", async () => {
    const { allRows } = await import("@/lib/server/accounts/store");
    const row = (i: number) => ({ name: `Bulk ${i}`, notes: "bulk-test", archived: true });
    if ((await rest("acc_vendors?notes=eq.bulk-test&select=id&offset=1000&limit=1")).body.length === 0) await rest("acc_vendors", { method: "POST", body: JSON.stringify(Array.from({ length: 1005 }, (_, i) => row(i))) });
    const rows = await allRows<{ id: string }>("acc_vendors", { select: "id", notes: "eq.bulk-test", order: "id.asc" });
    expect(rows.length).toBeGreaterThanOrEqual(1005);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  });

  it("closes everything to someone the moment they're removed", async () => {
    const gone = await makeStaff("accounts");
    token.accounts = await sessionFor(gone.id);
    expect((await as("accounts", () => a.saveClient({}, form({ name: "" })))).errors).toBeTruthy();
    await rpc("staff_remove", { p_actor: id.owner, p_user: gone.id });
    expect((await as("accounts", () => a.saveClient({}, form({ name: "Should not save", country: "IN", state_code: "27", currency: "INR" })))).to).toBe("/admin/login");
    expect((await saveDraft(gone.id, draftData(client))).body.message).toBe("NOT_ALLOWED");
  });
});
