"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { buildFigures, isEmail, issueProblems, readBank, readClient, readDocument, readSettings, type Errors, type RawDocument } from "@/lib/accounts/input";
import { pdfFileName } from "@/lib/accounts/pdf";
import { docHref, KINDS, type Doc, type DocFigures, type Kind } from "@/lib/accounts/types";
import { clientIp } from "@/lib/rate-limit";
import { requireStaff } from "@/lib/server/staff/access";
import { confirmPassword } from "@/lib/server/staff/sign-in";
import { staffRpc, StaffRuleError } from "@/lib/server/staff/supabase";
import { emailFrom, sendMail } from "@/lib/server/accounts/email";
import { isPdf, isPng, readFile, removeFile, sha256Hex, uploadFile } from "@/lib/server/accounts/files";
import { getClient, getConversion, getDocument, getSettings } from "@/lib/server/accounts/store";

export interface FormState {
  error?: string;
  /** Problems by field name. */
  errors?: Errors;
  done?: string;
}

/** Plain words for the rules raised in 0005_accounts.sql. */
const RULES: Record<string, string> = {
  NOT_ALLOWED: "Your login can't change this.",
  LOCKED: "This has been issued, so it can't be changed or deleted. You can cancel it instead.",
  CHANGED: "Someone changed this while you had it open. Reload the page and try again.",
  SETTINGS_INCOMPLETE: "Fill in your company details in Settings first.",
  LUT_MISSING: "Add your LUT number in Settings first.",
  SOURCE_NOT_ISSUED: "Only an issued quote or proforma can be turned into an invoice.",
  NOT_ISSUED: "This isn't an issued document.",
  REASON_NEEDED: "Give a reason for cancelling.",
  PDF_MISSING: "The PDF isn't saved yet. Open the document, wait for the PDF, then send it.",
  ALREADY_SENT: "This email was already sent. Open the document to see it.",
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

/** Only what acc_save_draft stores. */
const draftFields = (d: DocFigures & Pick<Doc, "due_days" | "reference" | "notes" | "terms">) => ({
  currency: d.currency, fx_micro: d.fx_micro, place_of_supply: d.place_of_supply, pay_igst: d.pay_igst, tax_mode: d.tax_mode, lines: d.lines, gross: d.gross, discount: d.discount, taxable: d.taxable,
  cgst: d.cgst, sgst: d.sgst, igst: d.igst, total: d.total, total_inr: d.total_inr, due_days: d.due_days, reference: d.reference, notes: d.notes, terms: d.terms,
});
type Saved = { id: string; version: number };

export async function saveDocument(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  const kind = text(f, "kind") as Kind;
  if (!Object.hasOwn(KINDS, kind)) return { error: "Choose what to make." };
  let raw: RawDocument;
  try {
    raw = JSON.parse(text(f, "doc")) as RawDocument;
  } catch {
    return { error: "That didn't arrive properly. Please try again." };
  }
  if (!raw || typeof raw !== "object") return { error: "That didn't arrive properly. Please try again." };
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

export async function issueDocument(_prev: FormState, f: FormData): Promise<FormState> {
  const me = await requireStaff("accounts:write");
  return run(async () => {
    const [doc, settings] = await Promise.all([getDocument(text(f, "id")), getSettings()]);
    const client = doc && (await getClient(doc.client_id));
    if (!doc || !client) return { error: "This draft no longer exists." };
    if (doc.status !== "draft") return { error: RULES.LOCKED };
    if (doc.version !== version(f)) return { error: RULES.CHANGED };

    // Work everything out again: the client or settings may have changed since this was saved.
    const fresh = buildFigures(doc, settings, client);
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
    if (!source || !client || source.kind === "invoice") return { error: RULES.SOURCE_NOT_ISSUED };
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
      const doc = (await getDocument(id))!;
      result = await sendMail({ request, to, cc: cc || null, replyTo: doc.company_snapshot?.email ?? null, subject, body, file: { name: pdfFileName(doc), bytes: await readFile(doc.pdf_path!) } });
    } catch (e) {
      console.error("[accounts] could not read the PDF to email", (e as Error).message);
      result = { ok: false, error: "The saved PDF couldn't be opened. It was not sent." };
    }
    await staffRpc("acc_email_finish", { p_actor: me.userId, p_request: request, p_ok: result.ok, p_provider_id: result.ok ? result.id : null, p_error: result.ok ? null : result.error });
    return result.ok ? { done: `Sent to ${to}.` } : { error: result.error };
  });
}
