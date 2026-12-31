/**
 * Reads for the Accounts pages (server-only; every page and action checks the role
 * before calling these). Balances and statuses come from the database's own lists
 * (acc_document_rows and friends), so every page shows the same figures.
 */
import { serviceSelect } from "@/lib/server/supabase-admin";
import type { CreditLine } from "@/lib/accounts/gst";
import type { Currency } from "@/lib/accounts/money";
import type { Bill, BillPayment, Category, Recurring, Vendor } from "@/lib/accounts/expenses";
import type { Period } from "@/lib/accounts/periods";
import type { Bank, Client, Doc, Kind, Method, Settings, State, Statement } from "@/lib/accounts/types";

const isId = (v: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

async function one<T>(table: string, query: Record<string, string>) {
  const [row] = await serviceSelect<T>(table, query);
  return row ?? null;
}
async function single<T>(table: string) {
  const row = await one<T>(table, { select: "*", id: "eq.1" });
  if (!row) throw new Error(`${table} has no row`);
  return row;
}
const byId = async <T>(table: string, id: string, select = "*") => (isId(id) ? one<T>(table, { select, id: `eq.${id}` }) : null);
/** Call a database function that only reads. */
const ask = async <T>(fn: string, args: Record<string, string>) => (await serviceSelect(`rpc/${fn}`, args)) as unknown as T;

export const getSettings = () => single<Settings>("acc_settings");
export const getBank = () => single<Bank & { version: number }>("acc_bank");
export const getClient = (id: string) => byId<Client>("acc_clients", id);
export const getDocument = (id: string) => byId<Doc>("acc_documents", id);

/** The invoice made from this quote or proforma, if there is one. */
export const getConversion = (sourceId: string) => one<{ id: string; kind: Kind; number: string | null }>("acc_documents", { select: "id,kind,number", source_id: `eq.${sourceId}`, status: "neq.cancelled" });

export const PAGE_SIZE = 50;
/** Text that is safe inside a PostgREST filter. */
const clean = (q: string) => q.replace(/[^\p{L}\p{N} @./&-]/gu, " ").trim().slice(0, 80);
const paged = (page: number) => ({ limit: String(PAGE_SIZE + 1), offset: String((page - 1) * PAGE_SIZE) });
const split = <T>(rows: T[]) => ({ rows: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE });
type Dates = Pick<Period, "from" | "to">;
const between = (column: string, p: Dates) => `(${column}.gte.${p.from},${column}.lte.${p.to})`;

/** Every matching row, however many. Supabase gives at most 1,000 at a time, so this asks until there are none left. `order` must end in id. */
export async function allRows<T>(table: string, query: Record<string, string>) {
  const out: T[] = [];
  for (;;) {
    const rows = await serviceSelect<T>(table, { ...query, limit: "1000", offset: String(out.length) });
    if (!rows.length) return out;
    out.push(...rows);
  }
}

// ── Clients ────────────────────────────────────────────────────────────────

export async function listClients({ q = "", archived = false, page = 1 } = {}) {
  const text = clean(q);
  return split(await serviceSelect<Client>("acc_clients", { select: "*", archived: `is.${archived}`, order: "name.asc,id.asc", ...(text ? { name: `ilike.*${text}*` } : {}), ...paged(page) }));
}
/** Every client that can be put on a document, for the picker. */
export const clientChoices = () =>
  serviceSelect<Pick<Client, "id" | "name" | "country" | "sez" | "state_code" | "currency" | "due_days">>("acc_clients", { select: "id,name,country,sez,state_code,currency,due_days", archived: "is.false", order: "name.asc", limit: "1000" });

// ── Documents ──────────────────────────────────────────────────────────────

export interface DocRow {
  id: string;
  kind: Kind;
  state: State;
  number: string | null;
  issue_date: string | null;
  due_date: string | null;
  created_at: string;
  client_id: string;
  /** The name on the issued copy, or the client's name now for a draft. */
  name: string;
  currency: Currency;
  total: number;
  total_inr: number;
  gst_inr: number;
  against_number: string | null;
  /** What has settled an invoice so far, and what is still due. */
  received: number;
  tds: number;
  credited: number;
  balance: number;
}
const DOC_ROW = "id,kind,state,number,issue_date,due_date,created_at,client_id,name,currency,total,total_inr,gst_inr,against_number,received,tds,credited,balance";
/** The filters on each list. */
export const DOC_FILTERS = {
  draft: { state: "eq.draft" },
  issued: { state: "eq.issued" },
  part_paid: { status: "eq.issued", balance: "gt.0", or: "(received.gt.0,tds.gt.0,credited.gt.0)" },
  unpaid: { balance: "gt.0" },
  overdue: { state: "eq.overdue" },
  expired: { state: "eq.expired" },
  paid: { state: "in.(paid,credited)" },
  cancelled: { state: "eq.cancelled" },
} as const satisfies Record<string, Record<string, string>>;
export type DocFilter = keyof typeof DOC_FILTERS;
export const FILTERS_FOR: Record<Kind, DocFilter[]> = {
  invoice: ["draft", "unpaid", "part_paid", "overdue", "paid", "cancelled"],
  quote: ["draft", "issued", "expired", "cancelled"],
  proforma: ["draft", "issued", "expired", "cancelled"],
  credit_note: ["draft", "issued", "cancelled"],
};

export const getDocRow = (id: string) => byId<DocRow>("acc_document_rows", id, DOC_ROW);

export async function listDocuments({ kind, filter, client, q = "", page = 1, limit }: { kind?: Kind; filter?: DocFilter; client?: string; q?: string; page?: number; limit?: number }) {
  const query: Record<string, string> = { select: DOC_ROW, order: "created_at.desc,id.desc", ...paged(page), ...(filter ? DOC_FILTERS[filter] : {}) };
  if (limit) query.limit = String(limit);
  if (kind) query.kind = `eq.${kind}`;
  if (client && isId(client)) query.client_id = `eq.${client}`;
  const text = clean(q);
  if (text) query.and = `(or(number.ilike."*${text}*",name.ilike."*${text}*"))`;
  return split(await serviceSelect<DocRow>("acc_document_rows", query));
}
/** Issued invoices and credit notes of a period: the list behind "Invoiced" and "GST". */
export const listSales = async (p: Dates, page = 1) =>
  split(await serviceSelect<DocRow>("acc_document_rows", { select: DOC_ROW, status: "eq.issued", kind: "in.(invoice,credit_note)", and: between("issue_date", p), order: "issue_date.desc,created_at.desc,id.desc", ...paged(page) }));

/** A client's invoices that still have something to pay, oldest first. */
export const openInvoices = async (client: string) => (isId(client) ? serviceSelect<DocRow>("acc_document_rows", { select: DOC_ROW, client_id: `eq.${client}`, balance: "gt.0", order: "issue_date.asc,created_at.asc", limit: "500" }) : []);

/** Credit notes against an invoice, newest first, drafts included. */
export const creditNotes = (invoice: string) =>
  serviceSelect<Pick<Doc, "id" | "kind" | "number" | "status" | "total" | "currency"> & { lines: CreditLine[] }>("acc_documents", { select: "id,kind,number,status,total,currency,lines", against_id: `eq.${invoice}`, order: "created_at.desc", limit: "500" });

// ── Payments ───────────────────────────────────────────────────────────────

export interface PaymentRow {
  id: string;
  kind: "received" | "refund";
  status: "active" | "reversed";
  client_id: string;
  name: string;
  paid_on: string;
  method: Method;
  reference: string | null;
  currency: Currency;
  amount: number;
  bank_inr: number;
  charge_inr: number;
  notes: string | null;
  tds: number;
  /** Not yet put on an invoice or refunded. */
  unused: number;
  invoices: string | null;
  created_at: string;
  created_by_name: string | null;
  reversed_at: string | null;
  reversed_by_name: string | null;
  reverse_reason: string | null;
}
export const getPayment = (id: string) => byId<PaymentRow>("acc_payment_rows", id);

export const PAYMENT_FILTERS = {
  received: { kind: "eq.received", status: "eq.active" },
  tds: { tds: "gt.0", status: "eq.active" },
  refund: { kind: "eq.refund", status: "eq.active" },
  credit: { unused: "gt.0" },
  reversed: { status: "eq.reversed" },
} as const satisfies Record<string, Record<string, string>>;
export type PaymentFilter = keyof typeof PAYMENT_FILTERS;

export async function listPayments({ filter, period, q = "", page = 1 }: { filter?: PaymentFilter; period?: Dates | null; q?: string; page?: number }) {
  const text = clean(q);
  const both = [period && between("paid_on", period).slice(1, -1), text && `or(reference.ilike."*${text}*",name.ilike."*${text}*",invoices.ilike."*${text}*")`].filter(Boolean).join(",");
  return split(await serviceSelect<PaymentRow>("acc_payment_rows", { select: "*", order: "paid_on.desc,created_at.desc,id.desc", ...paged(page), ...(filter ? PAYMENT_FILTERS[filter] : {}), ...(both ? { and: `(${both})` } : {}) }));
}

/** Where a part of a payment or credit note went. */
export interface Part {
  id: string;
  amount: number;
  tds: number;
  applied: boolean;
  created_at: string;
  payment: { id: string; paid_on: string; method: Method; reference: string | null } | null;
  credit: { id: string; kind: Kind; number: string; issue_date: string } | null;
  invoice: { id: string; kind: Kind; number: string } | null;
  refund: { id: string; paid_on: string } | null;
}
const PART = "id,amount,tds,applied,created_at,payment:acc_payments!from_payment(id,paid_on,method,reference),credit:acc_documents!from_credit(id,kind,number,issue_date),invoice:acc_documents!to_invoice(id,kind,number),refund:acc_payments!to_refund(id,paid_on)";
const parts = (query: Record<string, string>) => serviceSelect<Part>("acc_allocations", { select: PART, undone_at: "is.null", order: "created_at.asc", limit: "500", ...query });
export const partsOfInvoice = (id: string) => parts({ to_invoice: `eq.${id}` });
export const partsOfCredit = (id: string) => parts({ from_credit: `eq.${id}` });
/** For a reversed payment: the parts as they were when it was reversed. */
export function partsOfPayment(p: Pick<PaymentRow, "id" | "kind" | "reversed_at">) {
  const mine = { [p.kind === "refund" ? "to_refund" : "from_payment"]: `eq.${p.id}` };
  return parts(p.reversed_at ? { ...mine, undone_at: `eq.${p.reversed_at}` } : mine);
}

/** A client's unused credit, by currency. */
export async function clientCredit(client: string): Promise<Partial<Record<Currency, number>>> {
  if (!isId(client)) return {};
  const out: Partial<Record<Currency, number>> = {};
  for (const r of await serviceSelect<{ currency: Currency; unused: number }>("acc_credits", { select: "currency,unused", client_id: `eq.${client}`, limit: "1000" })) out[r.currency] = (out[r.currency] ?? 0) + r.unused;
  return out;
}

/** Credit notes with something unused: the other half of "clients' unused credit", next to payments. */
export async function unusedCreditNotes() {
  const left = await serviceSelect<{ credit_id: string; unused: number }>("acc_credits", { select: "credit_id,unused", credit_id: "not.is.null", order: "on_date.desc", limit: "100" });
  if (!left.length) return [];
  const rows = await serviceSelect<DocRow>("acc_document_rows", { select: DOC_ROW, id: `in.(${left.map((l) => l.credit_id).join(",")})` });
  return left.flatMap((l) => {
    const doc = rows.find((r) => r.id === l.credit_id);
    return doc ? [{ doc, unused: l.unused }] : [];
  });
}

// ── Vendors, expenses and bills ────────────────────────────────────────────

export const getVendor = (id: string) => byId<Vendor>("acc_vendors", id);
export async function listVendors({ q = "", archived = false, page = 1 } = {}) {
  const match = clean(q);
  return split(await serviceSelect<Vendor>("acc_vendors", { select: "*", archived: `is.${archived}`, order: "name.asc,id.asc", ...(match ? { name: `ilike.*${match}*` } : {}), ...paged(page) }));
}
export type VendorChoice = Pick<Vendor, "id" | "name" | "gstin">;
export const vendorChoices = () => serviceSelect<VendorChoice>("acc_vendors", { select: "id,name,gstin", archived: "is.false", order: "name.asc", limit: "1000" });

/** Cancelled bills only show under their own filter, so every other list adds up to the overview's figures. */
export const BILL_FILTERS = {
  unpaid: { balance: "gt.0" },
  overdue: { state: "eq.overdue" },
  paid: { state: "eq.paid" },
  cancelled: { state: "eq.cancelled" },
} as const satisfies Record<string, Record<string, string>>;
export type BillFilter = keyof typeof BILL_FILTERS;

export const getBill = (id: string) => byId<Bill>("acc_bill_rows", id);
export async function listBills({ filter, category, vendor, period, q = "", page = 1 }: { filter?: BillFilter; category?: Category; vendor?: string; period?: Dates | null; q?: string; page?: number }) {
  const match = clean(q);
  const both = [period && between("bill_date", period).slice(1, -1), match && `or(description.ilike."*${match}*",vendor.ilike."*${match}*",bill_number.ilike."*${match}*")`].filter(Boolean).join(",");
  const query: Record<string, string> = { select: "*", status: filter === "cancelled" ? "eq.cancelled" : "eq.active", order: "bill_date.desc,created_at.desc,id.desc", ...paged(page), ...(filter ? BILL_FILTERS[filter] : {}) };
  if (category) query.category = `eq.${category}`;
  if (vendor && isId(vendor)) query.vendor_id = `eq.${vendor}`;
  if (both) query.and = `(${both})`;
  return split(await serviceSelect<Bill>("acc_bill_rows", query));
}
/** Payments made on one bill, reversed ones included. */
export const billPayments = (bill: string) => serviceSelect<BillPayment>("acc_bill_payments", { select: "*", bill_id: `eq.${bill}`, order: "paid_on.asc,created_at.asc", limit: "500" });

export type PaidBill = BillPayment & { bill: Pick<Bill, "id" | "description" | "currency"> & { vendor: { name: string } | null } };
/** Bills paid in a period: with refunds, the list behind "money out". */
export const listPaidBills = async (p: Dates, page = 1) =>
  split(await serviceSelect<PaidBill>("acc_bill_payments", { select: "*,bill:acc_bills(id,description,currency,vendor:acc_vendors(name))", status: "eq.active", and: between("paid_on", p), order: "paid_on.desc,created_at.desc,id.desc", ...paged(page) }));

// ── Recurring invoices ─────────────────────────────────────────────────────

export type RecurringRow = Recurring & { client: { name: string } };
export const listRecurring = () => serviceSelect<RecurringRow>("acc_recurring", { select: "*,client:acc_clients(name)", order: "active.desc,next_on.asc.nullslast,id.asc", limit: "500" });
export const getRecurring = (id: string) => byId<RecurringRow>("acc_recurring", id, "*,client:acc_clients(name)");
/** Invoices made from one recurring invoice, newest first. */
export const madeFrom = (id: string) => serviceSelect<Pick<Doc, "id" | "kind" | "number" | "status" | "total" | "currency"> & { recurring_on: string }>("acc_documents", { select: "id,kind,number,status,total,currency,recurring_on", recurring_id: `eq.${id}`, order: "recurring_on.desc", limit: "100" });
/** Drafts the timer made that still need a person, newest first. */
export const recurringDrafts = async () => new Set((await serviceSelect<{ id: string }>("acc_documents", { select: "id", status: "eq.draft", recurring_id: "not.is.null", order: "created_at.desc", limit: "500" })).map((d) => d.id));
/** Is the database's timer on, and when did it last run? */
export const getTimer = () => ask<{ scheduled: boolean; ran_at: string | null }>("acc_timer_status", {});

// ── Dashboard and statements ───────────────────────────────────────────────

/** In rupees. The last group is always as of today, whatever the period. */
export interface Summary {
  invoiced: number;
  credited: number;
  gst: number;
  received: number;
  refunded: number;
  tds: number;
  months: { month: string; in: number; out: number }[];
  outstanding: number;
  outstanding_count: number;
  overdue: number;
  overdue_count: number;
  client_credit: number;
  /** Bills and expenses by bill date, and what was paid on bills by payment date. */
  expenses: number;
  bills_paid: number;
  bills_due: number;
  bills_due_count: number;
  bills_overdue_count: number;
  debtors: { client_id: string; name: string; amount: number }[];
}
export const getSummary = (p: Dates) => ask<Summary>("acc_summary", { p_from: p.from, p_to: p.to });
export const getStatement = (client: string, currency: Currency, p: Dates) => ask<Statement>("acc_statement", { p_client: client, p_currency: currency, p_from: p.from, p_to: p.to });

export interface SavedStatement {
  id: string;
  client_id: string;
  currency: Currency;
  from_date: string;
  to_date: string;
  closing: number;
  path: string;
  created_at: string;
}
export const getSavedStatement = (id: string) => byId<SavedStatement>("acc_statements", id);

// ── Emails and notices ─────────────────────────────────────────────────────

export interface EmailRow {
  id: string;
  to_email: string;
  cc_email: string | null;
  subject: string;
  status: "sending" | "sent" | "failed";
  error: string | null;
  sent_by_name: string | null;
  created_at: string;
}
const EMAIL = "id,to_email,cc_email,subject,status,error,sent_by_name,created_at";
export const listEmails = (documentId: string) => serviceSelect<EmailRow>("acc_emails", { select: EMAIL, document_id: `eq.${documentId}`, order: "created_at.desc", limit: "50" });
export const listStatementEmails = (client: string) =>
  serviceSelect<EmailRow & { acc_statements: SavedStatement }>("acc_emails", { select: `${EMAIL},acc_statements!inner(*)`, "acc_statements.client_id": `eq.${client}`, order: "created_at.desc", limit: "20" });

export const listNotices = (userId: string) => serviceSelect<{ id: number; message: string; created_at: string }>("acc_notices", { select: "id,message,created_at", for_user: `eq.${userId}`, read_at: "is.null", order: "id.desc", limit: "20" });
