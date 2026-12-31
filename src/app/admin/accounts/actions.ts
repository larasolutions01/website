"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { creditLeft, type CreditLine } from "@/lib/accounts/gst";
import { buildFigures, creditFigures, isEmail, issueProblems, readBank, readClient, readCredit, readDocument, readPayment, readRefund, readSettings, type Errors, type RawCredit, type RawDocument, type RawPayment } from "@/lib/accounts/input";
import { isCurrency, parseMoney } from "@/lib/accounts/money";
import { pdfFileName, statementFileName } from "@/lib/accounts/pdf";
import { statementPeriod } from "@/lib/accounts/periods";
import { docHref, KINDS, type Doc, type DocFigures, type Kind } from "@/lib/accounts/types";
import { clientIp } from "@/lib/rate-limit";
import { requireStaff } from "@/lib/server/staff/access";
import { confirmPassword } from "@/lib/server/staff/sign-in";
import { staffRpc, StaffRuleError } from "@/lib/server/staff/supabase";
import { emailFrom, sendMail } from "@/lib/server/accounts/email";
import { isPdf, isPng, readFile, removeFile, sha256Hex, uploadFile } from "@/lib/server/accounts/files";
import { clientCredit, creditNotes, getClient, getConversion, getDocument, getPayment, getSavedStatement, getSettings, getStatement, openInvoices } from "@/lib/server/accounts/store";

export interface FormState {
  error?: string;
  /** Problems by field name. */
  errors?: Errors;
  done?: string;
}

/** Plain words for the rules raised in 0005_accounts.sql and 0006_payments.sql. */
const RULES: Record<string, string> = {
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
};
const CHECK = "Please check the marked fields.";
const text = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v : "";
};
const getter = (f: FormData) => (k: string) => text(f, k);
const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const version = (f: FormData) => (/^\d+$/.test(text(f, "version")) ? Number(text(f, "version")) : null);

/** Run a change, then turn a broken rule or outage into a message. */
async function run(work: () => Promise<FormState>): Promise<FormState> {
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

// ── Settings and bank details ──────────────────────────────────────────────

export async function saveSettings(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const r = readSettings(getter(f));
  if (!r.ok) return { error: CHECK, errors: r.errors };
  return run(async () => {
    await staffRpc("acc_save_settings", { p_actor: me.userId, p_version: version(f), p_data: r.data });
    return { done: "Settings saved. Documents already issued keep the old details." };
  });
}

const MAX_LOGO = 400_000;
export async function saveLogo(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  if (text(f, "remove") === "yes") {
    return run(async () => {
      await staffRpc("acc_set_logo", { p_actor: me.userId, p_path: null });
      return { done: "Logo removed." };
    });
  }
  const file = f.get("logo");
  if (!(file instanceof Blob) || !file.size) return { error: "Choose an image first." };
  if (file.size > MAX_LOGO) return { error: "That image is too large. Try a simpler one." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPng(bytes)) return { error: "That isn't an image this can use. Try a PNG or JPG." };
  return run(async () => {
    // A new name each time: older documents keep the logo they were issued with.
    const path = `logo/${crypto.randomUUID()}.png`;
    await uploadFile(path, bytes, "image/png");
    await staffRpc("acc_set_logo", { p_actor: me.userId, p_path: path });
    return { done: "Logo saved." };
  });
}

export async function saveBank(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:bank");
  const r = readBank(getter(f));
  if (!r.ok) return { error: CHECK, errors: r.errors };
  return run(async () => {
    const h = await headers();
    const checked = await confirmPassword(me, text(f, "password"), h.get("cf-connecting-ip")?.trim() || clientIp(h));
    if (!checked.ok) return { errors: { password: checked.error } };
    await staffRpc("acc_save_bank", { p_actor: me.userId, p_version: version(f), p_data: r.data });
    return { done: "Bank details saved. The change is in the activity log and other owners will see a notice." };
  });
}

export async function dismissNotice(f: FormData): Promise<void> {
  const me = await requireStaff("accounts:bank");
  const id = Number(text(f, "notice"));
  if (!Number.isSafeInteger(id) || id < 1) return;
  await staffRpc("acc_dismiss_notice", { p_actor: me.userId, p_id: id });
  revalidatePath("/admin/accounts");
}

// ── Clients ────────────────────────────────────────────────────────────────

export async function saveClient(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const r = readClient(getter(f));
  if (!r.ok) return { error: CHECK, errors: r.errors };
  const id = text(f, "id");
  let saved = "";
  const state = await run(async () => {
    saved = await staffRpc<string>("acc_save_client", { p_actor: me.userId, p_id: isId(id) ? id : null, p_version: version(f), p_data: r.data });
    return { done: "Client saved. Documents already issued keep the old details." };
  });
  if (!id && saved) redirect(`/admin/accounts/clients/${saved}`);
  return state;
}

export async function archiveClient(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const id = text(f, "id");
  if (!isId(id)) return { error: "That client doesn't exist." };
  const archived = text(f, "archived") === "yes";
  return run(async () => {
    await staffRpc("acc_archive_client", { p_actor: me.userId, p_id: id, p_archived: archived });
    return { done: archived ? "Archived. It no longer appears when making documents." : "Restored." };
  });
}

// ── Quotes, proformas and invoices ─────────────────────────────────────────

/** Read a form kept as JSON in one field. */
function parsed<T extends object>(f: FormData, k: string): T | null {
  try {
    const v: unknown = JSON.parse(text(f, k));
    return v && typeof v === "object" ? (v as T) : null;
  } catch {
    return null;
  }
}
const GARBLED = "That didn't arrive properly. Please try again.";

/** Only what acc_save_draft stores. */
const draftFields = (d: DocFigures & Pick<Doc, "due_days" | "reference" | "notes" | "terms"> & { reason?: string | null }) => ({
  currency: d.currency, fx_micro: d.fx_micro, place_of_supply: d.place_of_supply, pay_igst: d.pay_igst, tax_mode: d.tax_mode, lines: d.lines, gross: d.gross, discount: d.discount, taxable: d.taxable,
  cgst: d.cgst, sgst: d.sgst, igst: d.igst, total: d.total, total_inr: d.total_inr, due_days: d.due_days, reference: d.reference, notes: d.notes, terms: d.terms, reason: d.reason ?? null,
});
type Saved = { id: string; version: number };

export async function saveDocument(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const kind = text(f, "kind") as Kind;
  if (!Object.hasOwn(KINDS, kind) || kind === "credit_note") return { error: "Choose what to make." };
  const raw = parsed<RawDocument>(f, "doc");
  if (!raw) return { error: GARBLED };
  const id = text(f, "id");
  let saved: Saved | null = null;
  const state = await run(async () => {
    const [settings, client] = await Promise.all([getSettings(), getClient(text(f, "client_id"))]);
    if (!client) return { error: CHECK, errors: { client_id: "Choose a client." } };
    const r = readDocument(raw, settings, client);
    if (!r.ok) return { error: CHECK, errors: r.errors };
    saved = await staffRpc<Saved>("acc_save_draft", { p_actor: me.userId, p_id: isId(id) ? id : null, p_version: version(f), p_data: { kind, client_id: client.id, ...draftFields(r.data) } });
    return {};
  });
  if (saved) redirect(docHref({ kind, id: (saved as Saved).id }));
  return state;
}

/** What is left to credit on an invoice, not counting drafts. */
const leftToCredit = async (invoice: Doc) => creditLeft(invoice.lines, (await creditNotes(invoice.id)).filter((n) => n.status === "issued").map((n) => n.lines));

export async function saveCreditNote(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const raw = parsed<RawCredit>(f, "credit");
  if (!raw) return { error: GARBLED };
  const id = text(f, "id");
  let saved: Saved | null = null;
  const state = await run(async () => {
    const draft = isId(id) ? await getDocument(id) : null;
    const invoice = await getDocument(draft ? (draft.against_id ?? "") : text(f, "invoice"));
    if (!invoice || invoice.kind !== "invoice" || invoice.status !== "issued") return { error: RULES.INVOICE_NOT_ISSUED };
    const r = readCredit(raw, invoice, await leftToCredit(invoice));
    if (!r.ok) return { error: CHECK, errors: r.errors };
    const data = { kind: "credit_note", against_id: invoice.id, client_id: invoice.client_id, ...draftFields({ ...r.data, due_days: 0, reference: null, terms: null }) };
    saved = await staffRpc<Saved>("acc_save_draft", { p_actor: me.userId, p_id: draft?.id ?? null, p_version: version(f), p_data: data });
    return {};
  });
  if (saved) redirect(docHref({ kind: "credit_note", id: (saved as Saved).id }));
  return state;
}

/** The figures of a draft as they should be now, or null if a credit note no longer fits its invoice. */
async function freshFigures(doc: Doc, ...now: [Parameters<typeof buildFigures>[1], Parameters<typeof buildFigures>[2]]): Promise<DocFigures | null> {
  if (doc.kind !== "credit_note") return buildFigures(doc, ...now);
  const invoice = await getDocument(doc.against_id!);
  if (!invoice || invoice.status !== "issued") throw new StaffRuleError("INVOICE_NOT_ISSUED");
  const left = await leftToCredit(invoice);
  const amounts = left.map((_, i) => (doc.lines as CreditLine[]).reduce((n, l) => n + (l.of === i ? l.taxable : 0), 0));
  return amounts.some((n, i) => n > left[i]!.taxable) ? null : creditFigures(invoice, left, amounts);
}

export async function issueDocument(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  return run(async () => {
    const [doc, settings] = await Promise.all([getDocument(text(f, "id")), getSettings()]);
    const client = doc && (await getClient(doc.client_id));
    if (!doc || !client) return { error: "This draft no longer exists." };
    if (doc.status !== "draft") return { error: RULES.LOCKED };
    if (doc.version !== version(f)) return { error: RULES.CHANGED };

    // Work everything out again: the client or settings may have changed since this was saved.
    const fresh = await freshFigures(doc, settings, client);
    if (!fresh) return { error: RULES.CREDIT_TOO_MUCH };
    const problems = issueProblems({ ...fresh, kind: doc.kind }, settings, client);
    if (problems.length) return { error: problems.join(" ") };
    const same = (["tax_mode", "taxable", "cgst", "sgst", "igst", "total", "total_inr", "place_of_supply"] as const).every((k) => fresh[k] === doc[k]);
    if (!same) {
      await staffRpc("acc_save_draft", { p_actor: me.userId, p_id: doc.id, p_version: doc.version, p_data: draftFields({ ...doc, ...fresh }) });
      return { error: "The client or company details changed since this draft was saved, so the figures were worked out again. Check them, then press Issue." };
    }
    const number = await staffRpc<string>("acc_issue", { p_actor: me.userId, p_id: doc.id, p_version: doc.version, p_client_version: client.version, p_settings_version: settings.version });
    return { done: `Issued as ${number}.` };
  });
}

export async function cancelDocument(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const id = text(f, "id");
  const reason = text(f, "reason").trim();
  if (!isId(id)) return { error: RULES.NOT_ISSUED };
  if (reason.length > 500) return { error: "Keep the reason under 500 characters." };
  return run(async () => {
    await staffRpc("acc_cancel", { p_actor: me.userId, p_id: id, p_reason: reason });
    return { done: "Cancelled. The number stays on record and won't be used again." };
  });
}

export async function deleteDraft(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const doc = await getDocument(text(f, "id"));
  if (!doc) return { error: "This draft no longer exists." };
  const state = await run(async () => {
    await staffRpc("acc_delete_draft", { p_actor: me.userId, p_id: doc.id });
    return {};
  });
  if (!state.error) redirect(`/admin/accounts/${KINDS[doc.kind].slug}`);
  return state;
}

/** One click: a draft invoice with the same client and lines, at today's GST settings. */
export async function convertDocument(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  let to = "";
  const state = await run(async () => {
    const [source, settings] = await Promise.all([getDocument(text(f, "id")), getSettings()]);
    const client = source && (await getClient(source.client_id));
    if (!source || !client || !["quote", "proforma"].includes(source.kind)) return { error: RULES.SOURCE_NOT_ISSUED };
    const days = client.due_days ?? settings.default_due_days ?? source.due_days;
    const data = { kind: "invoice", client_id: client.id, source_id: source.id, ...draftFields({ ...source, ...buildFigures(source, settings, client), due_days: days }) };
    try {
      to = (await staffRpc<Saved>("acc_save_draft", { p_actor: me.userId, p_id: null, p_version: null, p_data: data })).id;
    } catch (e) {
      const existing = e instanceof StaffRuleError && e.code === "ALREADY_CONVERTED" ? await getConversion(source.id) : null;
      if (!existing) throw e;
      to = existing.id;
    }
    return {};
  });
  if (to) redirect(docHref({ kind: "invoice", id: to }));
  return state;
}

const MAX_PDF = 900_000;
/** Keep the PDF the browser drew from the issued figures. Only the first one is ever kept. */
export async function savePdf(f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const id = text(f, "id");
  const status = text(f, "status");
  const file = f.get("file");
  if (!isId(id) || !["issued", "cancelled"].includes(status)) return { error: RULES.NOT_ISSUED };
  if (!(file instanceof Blob) || !file.size || file.size > MAX_PDF) return { error: "The PDF is missing or too large. A smaller logo may help." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return { error: "That isn't a PDF." };
  return run(async () => {
    const doc = await getDocument(id);
    if (!doc || doc.status !== status) return { error: RULES.CHANGED };
    if (status === "issued" ? doc.pdf_path : doc.cancelled_pdf_path) return {};
    const path = `documents/${id}/${status}-${crypto.randomUUID()}.pdf`;
    await uploadFile(path, bytes, "application/pdf");
    try {
      await staffRpc("acc_set_pdf", { p_actor: me.userId, p_id: id, p_path: path, p_sha256: await sha256Hex(bytes), p_status: status });
    } catch (e) {
      await removeFile(path); // someone else's copy got there first, or it was cancelled meanwhile
      if (e instanceof StaffRuleError && e.code === "PDF_EXISTS") return {};
      throw e;
    }
    return {};
  });
}

// ── Payments, credit and refunds ───────────────────────────────────────────

/** Save what was typed as a payment or refund, then open it. The id comes from the form, so pressing Save twice saves once. */
async function recordMoney(actor: string, f: FormData, kind: "payment" | "refund"): Promise<FormState> {
  const [id, currency] = [text(f, "id"), text(f, "currency")];
  const raw = parsed<RawPayment>(f, "payment");
  if (!raw || !isId(id) || !isCurrency(currency)) return { error: GARBLED };
  let saved = false;
  const state = await run(async () => {
    const [client, already] = await Promise.all([getClient(text(f, "client_id")), getPayment(id)]);
    if (already) {
      saved = true; // sent again after a slow answer: the first one counts
      return {};
    }
    if (!client) return { error: "Choose a client." };
    const args = { p_actor: actor, p_id: id };
    try {
      if (kind === "payment") {
        const r = readPayment(raw, (await openInvoices(client.id)).filter((i) => i.currency === currency), currency);
        if (!r.ok) return { error: CHECK, errors: r.errors };
        await staffRpc("acc_save_payment", { ...args, p_data: { client_id: client.id, ...r.data } });
      } else {
        const r = readRefund(raw, (await clientCredit(client.id))[currency] ?? 0, currency);
        if (!r.ok) return { error: CHECK, errors: r.errors };
        await staffRpc("acc_save_refund", { ...args, p_data: { client_id: client.id, ...r.data } });
      }
    } catch (e) {
      if (!(e instanceof StaffRuleError && e.code === "ALREADY_SAVED")) throw e;
    }
    saved = true;
    return {};
  });
  if (saved) redirect(`/admin/accounts/payments/${id}`);
  return state;
}
export async function savePayment(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  return recordMoney(me.userId, f, "payment");
}
export async function saveRefund(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  return recordMoney(me.userId, f, "refund");
}

export async function reversePayment(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const id = text(f, "id");
  const reason = text(f, "reason").trim();
  if (!isId(id)) return { error: "That payment doesn't exist." };
  if (reason.length > 500) return { error: "Keep the reason under 500 characters." };
  return run(async () => {
    await staffRpc("acc_reverse_payment", { p_actor: me.userId, p_id: id, p_reason: reason });
    return { done: "Reversed. It stays on record but no longer counts." };
  });
}

/** Put some of the client's unused credit on an invoice. */
export async function applyCredit(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const id = text(f, "id");
  const amount = parseMoney(text(f, "amount"));
  if (!isId(id)) return { error: RULES.NOT_ISSUED };
  if (!amount) return { error: CHECK, errors: { amount: "Enter an amount, such as 5000.00." } };
  return run(async () => {
    await staffRpc("acc_use_credit", { p_actor: me.userId, p_invoice: id, p_amount: amount });
    return { done: "Credit used on this invoice." };
  });
}
export async function removeCredit(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const id = text(f, "id");
  if (!isId(id)) return { error: "That isn't on this invoice any more." };
  return run(async () => {
    await staffRpc("acc_remove_credit", { p_actor: me.userId, p_id: id });
    return { done: "Taken off. It's back in the client's credit." };
  });
}

// ── Statements and email ───────────────────────────────────────────────────

/** Keep the statement PDF the browser drew, ready to preview and send. */
export async function saveStatement(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const currency = text(f, "currency");
  const file = f.get("file");
  if (!isCurrency(currency)) return { error: GARBLED };
  if (!(file instanceof Blob) || !file.size || file.size > MAX_PDF) return { error: "The PDF is missing or too large. A shorter period may help." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return { error: "That isn't a PDF." };
  const id = crypto.randomUUID();
  let saved = false;
  const state = await run(async () => {
    const client = await getClient(text(f, "client_id"));
    if (!client) return { error: "That client doesn't exist." };
    const { from, to } = statementPeriod({ fy: text(f, "fy"), part: text(f, "part") });
    // Someone may have recorded a payment since the page was opened.
    const { closing } = await getStatement(client.id, currency, { from, to });
    if (String(closing) !== text(f, "closing")) return { error: "The account has changed since you opened this page. Reload it and try again." };
    const path = `statements/${client.id}/${id}.pdf`;
    await uploadFile(path, bytes, "application/pdf");
    await staffRpc("acc_save_statement", { p_actor: me.userId, p_id: id, p_data: { client_id: client.id, currency, from_date: from, to_date: to, closing, path, sha256: await sha256Hex(bytes) } });
    saved = true;
    return {};
  });
  if (saved) redirect(`/admin/accounts/statements/${id}/send`);
  return state;
}

/** The file to attach: the saved PDF of a document or of a statement. */
async function attachment(id: string) {
  const statement = await getSavedStatement(id);
  if (statement) {
    const [client, settings] = await Promise.all([getClient(statement.client_id), getSettings()]);
    return { replyTo: settings.email, file: { name: statementFileName(client!, { from: statement.from_date, to: statement.to_date }), bytes: await readFile(statement.path) } };
  }
  const doc = (await getDocument(id))!;
  return { replyTo: doc.company_snapshot?.email ?? null, file: { name: pdfFileName(doc), bytes: await readFile(doc.pdf_path!) } };
}

/** Email an issued document or a saved statement, exactly as previewed. */
export async function sendDocument(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const [id, request, to, cc, subject, body] = ["id", "request", "to", "cc", "subject", "body"].map((k) => text(f, k).trim()) as [string, string, string, string, string, string];
  if (!isId(id) || !isId(request)) return { error: RULES.NOT_ISSUED };
  const errors: Errors = {};
  if (!isEmail(to)) errors.to = "Enter one valid email address.";
  if (cc && !isEmail(cc)) errors.cc = "Enter one valid email address, or leave this empty.";
  if (!subject || subject.length > 200 || /[\r\n]/.test(subject)) errors.subject = "Enter a subject of up to 200 characters.";
  if (!body || body.length > 5000) errors.body = "Enter a message of up to 5,000 characters.";
  if (Object.keys(errors).length) return { error: CHECK, errors };
  if (!emailFrom()) return { error: "Email isn't set up yet. Download the PDF and send it yourself for now." };
  return run(async () => {
    await staffRpc("acc_email_start", { p_actor: me.userId, p_request: request, p_document: id, p_to: to, p_cc: cc || null, p_subject: subject, p_body: body });
    let result: Awaited<ReturnType<typeof sendMail>>;
    try {
      result = await sendMail({ request, to, cc: cc || null, subject, body, ...(await attachment(id)) });
    } catch (e) {
      console.error("[accounts] could not read the PDF to email", (e as Error).message);
      result = { ok: false, error: "The saved PDF couldn't be opened. It was not sent." };
    }
    await staffRpc("acc_email_finish", { p_actor: me.userId, p_request: request, p_ok: result.ok, p_provider_id: result.ok ? result.id : null, p_error: result.ok ? null : result.error });
    return result.ok ? { done: `Sent to ${to}.` } : { error: result.error };
  });
}
