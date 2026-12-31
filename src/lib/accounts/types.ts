/** Shapes shared by the Accounts pages, server and PDF. Column names match supabase/migrations/0005_accounts.sql. */
import type { Line, TaxMode, Totals } from "./gst";
import type { Currency } from "./money";

export const KINDS = {
  quote: { slug: "quotes", one: "Quote", many: "Quotes", due: "Valid until", days: "Valid for (days)" },
  proforma: { slug: "proformas", one: "Proforma invoice", many: "Proforma invoices", due: "Valid until", days: "Valid for (days)" },
  invoice: { slug: "invoices", one: "Invoice", many: "Invoices", due: "Due date", days: "Payment due in (days)" },
} as const;
export type Kind = keyof typeof KINDS;
export const kindFromSlug = (slug: string | undefined) => (Object.keys(KINDS) as Kind[]).find((k) => KINDS[k].slug === slug) ?? null;
export const docHref = (d: { kind: Kind; id: string }, rest = "") => `/admin/accounts/${KINDS[d.kind].slug}/${d.id}${rest}`;

export interface Service {
  name: string;
  sac: string;
  gstBps: number | null;
}
/** The company details copied onto an issued document. */
export interface Company {
  legal_name: string | null;
  trade_name: string | null;
  address: string | null;
  city: string | null;
  state_code: string | null;
  postal_code: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  gst_registered: boolean | null;
  gstin: string | null;
  pan: string | null;
  lut_number: string | null;
  signatory: string | null;
  logo_path: string | null;
}
export interface Settings extends Company {
  invoice_prefix: string;
  default_terms: string | null;
  default_due_days: number | null;
  services: Service[];
  version: number;
}
export interface Bank {
  account_name: string | null;
  bank_name: string | null;
  account_number: string | null;
  ifsc: string | null;
  branch: string | null;
  swift: string | null;
  upi: string | null;
}
/** The client details copied onto an issued document. */
export interface Party {
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state_code: string | null;
  postal_code: string | null;
  country: string;
  gstin: string | null;
  sez: boolean;
}
export interface Client extends Party {
  id: string;
  currency: Currency;
  due_days: number | null;
  notes: string | null;
  archived: boolean;
  version: number;
}

export type StoredStatus = "draft" | "issued" | "cancelled";
/** The parts of a document that are worked out from what was typed. */
export interface DocFigures extends Totals {
  currency: Currency;
  fx_micro: number;
  place_of_supply: string | null;
  pay_igst: boolean;
  tax_mode: TaxMode;
  lines: Line[];
  total_inr: number;
}
export interface Doc extends DocFigures {
  id: string;
  kind: Kind;
  status: StoredStatus;
  number: string | null;
  client_id: string;
  issue_date: string | null;
  due_date: string | null;
  due_days: number;
  reference: string | null;
  notes: string | null;
  terms: string | null;
  source_id: string | null;
  client_snapshot: Party | null;
  company_snapshot: Company | null;
  bank_snapshot: Bank | null;
  pdf_path: string | null;
  cancelled_pdf_path: string | null;
  created_at: string;
  updated_at: string;
  created_by_name: string | null;
  issued_at: string | null;
  issued_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
  version: number;
}

/** Today's date in India, as YYYY-MM-DD. */
export const todayIst = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "2026-12-31" → "31 Dec 2026" */
export const fmtDate = (d: string | null) => (d ? `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : "Not set");

export const STATUS_LABEL = { draft: "Draft", issued: "Issued", overdue: "Overdue", expired: "Expired", cancelled: "Cancelled" } as const;
export type ShownStatus = keyof typeof STATUS_LABEL;
/** What to show: an issued invoice past its due date is Overdue, a quote past its date has Expired. */
export function statusOf(d: Pick<Doc, "status" | "kind" | "due_date">, today = todayIst()): ShownStatus {
  if (d.status !== "issued" || !d.due_date || d.due_date >= today) return d.status;
  return d.kind === "invoice" ? "overdue" : "expired";
}
