/** What every Accounts action shares: reading a form, running a change, and plain words for what went wrong (server-only). */
import { revalidatePath } from "next/cache";
import type { Errors } from "@/lib/accounts/input";
import type { Doc, DocFigures } from "@/lib/accounts/types";
import { StaffRuleError } from "@/lib/server/staff/supabase";

export interface FormState {
  error?: string;
  /** Problems by field name. */
  errors?: Errors;
  done?: string;
}

/** Plain words for the rules raised in the database (0005 to 0007 in supabase/migrations). */
export const RULES: Record<string, string> = {
  NOT_ALLOWED: "Your login can't change this.",
  LOCKED: "This has been issued, so it can't be changed or deleted. You can cancel it instead.",
  CHANGED: "Someone changed this while you had it open. Reload the page and try again.",
  SETTINGS_INCOMPLETE: "Fill in your company details in Settings first.",
  LUT_MISSING: "Add your LUT number in Settings first.",
  SOURCE_NOT_ISSUED: "Only an issued quote or proforma can be turned into an invoice.",
  NOT_ISSUED: "This isn't an issued document.",
  REASON_NEEDED: "Give a reason of at least 3 letters.",
  PDF_MISSING: "The PDF isn't saved yet. Open the document, wait for the PDF, then send it.",
  ALREADY_SENT: "This email was already sent.",
  INVOICE_NOT_ISSUED: "That invoice isn't issued any more, so it can't be credited.",
  CREDIT_TOO_MUCH: "This is more than is left to credit on the invoice. Edit the amounts and try again.",
  HAS_PAYMENTS: "This invoice has payments or a credit note, so it can't be cancelled. Use a credit note, or reverse the payments first.",
  REFUNDED: "Some of this money was refunded to the client. Reverse the refund first.",
  TOO_MUCH: "That's more than is due on the invoice. Reload the page to see what's left.",
  NO_CREDIT: "The client doesn't have that much unused credit.",
  NOT_THEIR_INVOICE: "One of these invoices can't take this payment. Reload the page and try again.",
  ALREADY_REVERSED: "This was already reversed.",
  FUTURE_DATE: "The date is in the future.",
  BILL_PAID: "This has a payment on it. Reverse the payment first, then change or cancel it.",
  BILL_TOO_MUCH: "That's more than is left to pay. Reload the page to see what's left.",
  BILL_NOT_ACTIVE: "This was cancelled, so it can't be changed.",
  SAME_BILL: "This vendor's bill with this number is already saved for that financial year. Look for it in the list first.",
  NO_PAYMENT: "That payment doesn't exist.",
  PAST_START: "Choose today or a later date for the first one.",
};
export const CHECK = "Please check the marked fields.";
export const text = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v : "";
};
export const getter = (f: FormData) => (k: string) => text(f, k);
export const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
export const version = (f: FormData) => (/^\d+$/.test(text(f, "version")) ? Number(text(f, "version")) : null);

/** Run a change, then turn a broken rule or outage into a message. */
export async function run(work: () => Promise<FormState>): Promise<FormState> {
  let state: FormState;
  try {
    state = await work();
  } catch (e) {
    if (e instanceof StaffRuleError) return { error: RULES[e.code] ?? "That change isn't allowed." };
    console.error("[accounts] change failed", (e as Error).message);
    return { error: "That didn't save. Please try again in a moment." };
  }
  revalidatePath("/admin/accounts", "layout");
  return state;
}

/** Read a form kept as JSON in one field. */
export function parsed<T extends object>(f: FormData, k: string): T | null {
  try {
    const v: unknown = JSON.parse(text(f, k));
    return v && typeof v === "object" ? (v as T) : null;
  } catch {
    return null;
  }
}
export const GARBLED = "That didn't arrive properly. Please try again.";

/** Only what acc_save_draft stores. */
export const draftFields = (d: DocFigures & Pick<Doc, "due_days" | "reference" | "notes" | "terms"> & { reason?: string | null }) => ({
  currency: d.currency, fx_micro: d.fx_micro, place_of_supply: d.place_of_supply, pay_igst: d.pay_igst, tax_mode: d.tax_mode, lines: d.lines, gross: d.gross, discount: d.discount, taxable: d.taxable,
  cgst: d.cgst, sgst: d.sgst, igst: d.igst, total: d.total, total_inr: d.total_inr, due_days: d.due_days, reference: d.reference, notes: d.notes, terms: d.terms, reason: d.reason ?? null,
});
