/**
 * The Accounts actions and pages for real: signed-in staff, the local database
 * and file store. Only the email service is a stand-in, so nothing is ever sent.
 */
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as a from "@/app/admin/accounts/actions";
import { GET as openPdf } from "@/app/admin/accounts/[kind]/[id]/pdf/route";
import { GET as openStatement } from "@/app/admin/accounts/statements/[id]/pdf/route";
import { SETTINGS, draftData, getDoc, getRow, makeClient, makeDraft, makeInvoice, makePayment, makeStaff, saveDraft, sessionFor, setSettings, today } from "./helpers/accounts-fixtures";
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

  it("lets Viewer and Admin run no action at all", async () => {
    const d = await makeDraft(id.accounts, client);
    await makePayment(id.accounts, client, 100, []);
    const f = form({ id: d.id, version: "1", kind: "invoice", client_id: client, doc: rawDoc(), reason: "reason", status: "issued", file: PDF, request: randomUUID(), to: "a@example.test", subject: "s", body: "b", name: "x", payment: JSON.stringify(typed()), credit: "{}", currency: "INR", closing: "0", amount: "1", invoice: d.id, password: "made-up-password-1", notice: "1" });
    const all = Object.entries(a).filter(([, v]) => typeof v === "function") as [string, (...args: unknown[]) => Promise<unknown>][];
    expect(all.length).toBeGreaterThanOrEqual(20);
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

  it("closes everything to someone the moment they're removed", async () => {
    const gone = await makeStaff("accounts");
    token.accounts = await sessionFor(gone.id);
    expect((await as("accounts", () => a.saveClient({}, form({ name: "" })))).errors).toBeTruthy();
    await rpc("staff_remove", { p_actor: id.owner, p_user: gone.id });
    expect((await as("accounts", () => a.saveClient({}, form({ name: "Should not save", country: "IN", state_code: "27", currency: "INR" })))).to).toBe("/admin/login");
    expect((await saveDraft(gone.id, draftData(client))).body.message).toBe("NOT_ALLOWED");
  });
});
