/**
 * Reads what a person typed into the Accounts forms, checks it, and says in
 * plain words what's wrong. The server uses this for every save; the pages use
 * parts of it to show totals while typing. Nothing is filled in for them.
 */
import { computeCredit, computeDocument, gstinProblem, STATES, taxModeFor, type CreditLeft, type CreditLine, type Discount, type LineInput } from "./gst";
import { formatMoney, isCurrency, MAX_AMOUNT, parseMoney, parsePercent, parseQty, parseRate, toInr, type Currency } from "./money";
import { fmtDate, METHODS, todayIst, type Bank, type Client, type Doc, type DocFigures, type Kind, type Method, type Service, type Settings } from "./types";

export type Errors = Record<string, string>;
export type Read<T> = { ok: true; data: T } | { ok: false; errors: Errors };
type Get = (key: string) => string;

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)).join("");
/** Every character in public/fonts/noto-sans-*.ttf. */
export const PRINTABLE = range(0x20, 0x7e) + range(0xa0, 0x17f) + range(0x2010, 0x2015) + range(0x2018, 0x201e) + "†‡•…‰′″‹›€₹™−";
const printable = new Set(PRINTABLE);
/** Characters the PDF can't print, each once. */
export const unprintable = (s: string) => [...new Set(s)].filter((c) => c !== "\n" && !printable.has(c)).join(" ");

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
export const isEmail = (s: string) => s.length <= 254 && EMAIL.test(s);

/** Collects tidied values and any errors, field by field. */
export function reader(get: Get) {
  const errors: Errors = {};
  const fail = (key: string, message: string) => void (errors[key] ??= message);
  const text = (key: string, max: number, { required, lines, print = true, name = key }: { required?: string; lines?: boolean; print?: boolean; name?: string } = {}) => {
    let v = get(key).normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, " ").trim();
    if (!lines) v = v.replace(/\s*\n\s*/g, " ");
    if (!v) {
      if (required) fail(name, required);
      return null;
    }
    if (v.length > max) fail(name, `Use at most ${max} characters.`);
    const bad = print ? unprintable(v) : "";
    if (bad) fail(name, `These characters can't be printed on a PDF: ${bad}`);
    return v;
  };
  const code = (key: string, pattern: RegExp, message: string) => {
    const v = get(key).replace(/\s/g, "").toUpperCase();
    if (!v) return null;
    if (!pattern.test(v)) fail(key, message);
    return v;
  };
  const email = (key: string) => {
    const v = text(key, 254);
    if (v && !isEmail(v)) fail(key, "Enter a valid email address.");
    return v;
  };
  const state = (key: string) => {
    const v = get(key).trim();
    if (v && !STATES[v]) fail(key, "Choose a state from the list.");
    return v || null;
  };
  const days = (key: string) => {
    const v = get(key).trim();
    if (!v) return null;
    if (!/^\d{1,3}$/.test(v) || Number(v) > 365) fail(key, "Enter a whole number of days, from 0 to 365.");
    return Number(v);
  };
  /** A real date from 2020 on. `latest` is today, for things that have already happened. */
  const date = (key: string, latest?: string) => {
    const v = get(key).trim();
    const real = /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
    if (!real) fail(key, "Choose the date.");
    else if (latest && v > latest) fail(key, "This date is in the future.");
    else if (v < "2020-01-01") fail(key, `Check the year: ${fmtDate(v)} is too long ago.`);
    return v;
  };
  const amount = <T extends number | null>(key: string, empty: T, typed = get(key)) => {
    if (!typed.trim()) return empty;
    const n = parseMoney(typed);
    if (n === null) fail(key, "Enter an amount, such as 12500.00.");
    return n;
  };
  const done = <T>(data: T): Read<T> => (Object.keys(errors).length ? { ok: false, errors } : { ok: true, data });
  return { errors, fail, text, code, email, state, days, date, amount, done };
}

const SAC = /^\d{4,8}$/;
const SAC_HELP = "A SAC code is 4 to 8 digits.";

function parseJsonList(s: string): Record<string, unknown>[] {
  try {
    const v: unknown = JSON.parse(s || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
  } catch {
    return [];
  }
}
export const str = (v: unknown) => (typeof v === "string" ? v : "");

export type SettingsInput = Omit<Settings, "version" | "logo_path">;
export function readSettings(get: Get): Read<SettingsInput> {
  const r = reader(get);
  const answer = get("gst_registered");
  const registered = answer === "yes" ? true : answer === "no" ? false : null;
  const state_code = r.state("state_code");
  const gstin = registered ? r.code("gstin", /^[0-9A-Z]{15}$/, "A GSTIN has 15 letters and digits.") : null;
  if (gstin && !r.errors.gstin) {
    const problem = gstinProblem(gstin, state_code);
    if (problem) r.fail("gstin", problem);
  }
  const pan = r.code("pan", /^[A-Z]{5}\d{4}[A-Z]$/, "A PAN looks like ABCDE1234F.");
  if (pan && gstin && !r.errors.pan && !r.errors.gstin && gstin.slice(2, 12) !== pan) r.fail("pan", "This PAN doesn't match the one inside your GSTIN.");

  const services: Service[] = [];
  parseJsonList(get("services")).forEach((s, i) => {
    const [name, sac, gst] = [str(s.name).trim(), str(s.sac).trim(), str(s.gst).trim()];
    if (!name && !sac && !gst) return;
    const gstBps = gst ? parsePercent(gst) : null;
    if (!name || name.length > 200) r.fail("services", `Service ${i + 1}: enter a name.`);
    else if (unprintable(name)) r.fail("services", `Service ${i + 1}: these characters can't be printed on a PDF: ${unprintable(name)}`);
    if (sac && !SAC.test(sac)) r.fail("services", `Service ${i + 1}: ${SAC_HELP}`);
    if (gst && gstBps === null) r.fail("services", `Service ${i + 1}: enter the GST rate as a number, such as 18.`);
    services.push({ name, sac, gstBps });
  });
  if (services.length > 100) r.fail("services", "Keep at most 100 services.");

  return r.done({
    legal_name: r.text("legal_name", 200), trade_name: r.text("trade_name", 200), address: r.text("address", 500, { lines: true }), city: r.text("city", 100), state_code,
    postal_code: r.text("postal_code", 12), email: r.email("email"), phone: r.text("phone", 40), website: r.text("website", 200), gst_registered: registered, gstin, pan,
    lut_number: registered ? r.text("lut_number", 40) : null, signatory: r.text("signatory", 100),
    invoice_prefix: r.code("invoice_prefix", /^[A-Z0-9/-]{1,3}$/, "Use at most 3 letters, digits, - or /. Invoice numbers can't be longer than 16 characters.") ?? "",
    default_terms: r.text("default_terms", 2000, { lines: true }), default_due_days: r.days("default_due_days"), services,
  });
}

export function readBank(get: Get): Read<Bank> {
  const r = reader(get);
  const account_number = r.code("account_number", /^[0-9A-Z]{4,34}$/, "Check the account number: digits only, with no dashes.");
  const need = (what: string) => (account_number ? { required: `Enter the ${what}.` } : {});
  const ifsc = r.code("ifsc", /^[A-Z]{4}0[A-Z0-9]{6}$/, "An IFSC looks like ABCD0123456.");
  if (account_number && !ifsc) r.fail("ifsc", "Enter the IFSC.");
  return r.done({
    account_name: r.text("account_name", 200, need("name on the account")), bank_name: r.text("bank_name", 200, need("bank's name")), account_number, ifsc, branch: r.text("branch", 200),
    swift: r.code("swift", /^[A-Z0-9]{8}([A-Z0-9]{3})?$/, "A SWIFT code has 8 or 11 characters."), upi: r.text("upi", 100),
  });
}

export type ClientInput = Omit<Client, "id" | "archived" | "version">;
export function readClient(get: Get): Read<ClientInput> {
  const r = reader(get);
  const country = get("country").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) r.fail("country", "Choose a country.");
  const india = country === "IN";
  const state_code = india ? r.state("state_code") : null;
  if (india && !state_code) r.fail("state_code", "Choose the state. It decides which GST applies.");
  const gstin = india ? r.code("gstin", /^[0-9A-Z]{15}$/, "A GSTIN has 15 letters and digits.") : null;
  if (gstin && !r.errors.gstin) {
    const problem = gstinProblem(gstin, state_code);
    if (problem) r.fail("gstin", problem);
  }
  const currency = get("currency");
  if (!isCurrency(currency)) r.fail("currency", "Choose a currency.");
  return r.done({
    name: r.text("name", 200, { required: "Enter the client's name." }) ?? "", contact_name: r.text("contact_name", 200), email: r.email("email"), phone: r.text("phone", 40),
    address: r.text("address", 500, { lines: true }), city: r.text("city", 100), state_code, postal_code: r.text("postal_code", 12), country, gstin, sez: india && get("sez") === "on",
    currency: currency as Currency, due_days: r.days("due_days"), notes: r.text("notes", 2000, { lines: true, print: false }),
  });
}

// ── Quotes, proformas and invoices ─────────────────────────────────────────

export interface RawLine {
  description: string;
  sac: string;
  qty: string;
  price: string;
  discountKind: string;
  discount: string;
  gst: string;
}
/** A document form exactly as typed. */
export interface RawDocument {
  currency: string;
  fx: string;
  place_of_supply: string;
  pay_igst: boolean;
  due_days: string;
  reference: string;
  notes: string;
  terms: string;
  lines: RawLine[];
}
export interface DocInput extends DocFigures {
  due_days: number;
  reference: string | null;
  notes: string | null;
  terms: string | null;
}
type TaxSettings = Pick<Settings, "gst_registered" | "state_code">;
type TaxClient = Pick<Client, "country" | "sez" | "state_code">;

/** Which GST applies and every total, from the lines. Used on save and again just before issuing. */
export function buildFigures(d: Pick<DocFigures, "currency" | "fx_micro" | "place_of_supply" | "pay_igst"> & { lines: LineInput[] }, settings: TaxSettings, client: TaxClient): DocFigures {
  const place = client.country === "IN" ? (d.place_of_supply ?? client.state_code) : null;
  const tax_mode = taxModeFor({ registered: settings.gst_registered === true, companyState: settings.state_code, country: client.country, sez: client.sez, placeOfSupply: place, payIgst: d.pay_igst });
  const fx_micro = d.currency === "INR" ? 1_000_000 : d.fx_micro;
  // Only the typed parts of each line go in, so an old or made-up total can't come out.
  const typed = d.lines.map(({ description, sac, qtyMilli, unitPrice, discount, gstBps }): LineInput => ({ description, sac, qtyMilli, unitPrice, discount, gstBps }));
  const figures = computeDocument(typed, tax_mode);
  return { currency: d.currency, fx_micro, place_of_supply: place, pay_igst: d.pay_igst, tax_mode, ...figures, total_inr: toInr(figures.total, fx_micro) };
}

export function readDocument(raw: RawDocument, settings: TaxSettings, client: TaxClient): Read<DocInput> {
  const r = reader((k) => str(raw[k as keyof RawDocument]));
  const currency: Currency | null = isCurrency(raw.currency) ? raw.currency : null;
  if (!currency) r.fail("currency", "Choose a currency.");
  const fx_micro = currency === "INR" ? 1_000_000 : parseRate(str(raw.fx));
  if (!fx_micro) r.fail("fx", `Enter how many rupees one ${currency ?? "unit"} is worth, such as 85.25.`);
  const place_of_supply = client.country === "IN" ? r.state("place_of_supply") : null;
  const due_days = r.days("due_days");
  if (due_days === null) r.fail("due_days", "Enter the number of days.");

  const rows = Array.isArray(raw.lines) ? raw.lines : [];
  if (!rows.length) r.fail("lines", "Add at least one line.");
  if (rows.length > 100) r.fail("lines", "Use at most 100 lines.");
  const lines = rows.slice(0, 101).map((row, i): LineInput => {
    const at = (k: string) => `lines.${i}.${k}`;
    const l = reader((k) => str(row[k as keyof RawLine]));
    const description = l.text("description", 1000, { required: "Describe what this is for.", lines: true }) ?? "";
    if (l.errors.description) r.fail(at("description"), l.errors.description);
    const sac = str(row.sac).trim();
    if (sac && !SAC.test(sac)) r.fail(at("sac"), SAC_HELP);
    const qtyMilli = parseQty(str(row.qty));
    if (!qtyMilli) r.fail(at("qty"), "Enter a quantity above 0.");
    const unitPrice = parseMoney(str(row.price));
    if (unitPrice === null) r.fail(at("price"), "Enter an amount, such as 12500.00.");
    const gst = str(row.gst).trim();
    const gstBps = gst ? parsePercent(gst) : settings.gst_registered ? null : 0;
    if (gstBps === null) r.fail(at("gst"), "Enter the GST rate, such as 18.");

    let discount: Discount = null;
    const typed = str(row.discount).trim();
    if (typed) {
      const value = row.discountKind === "amount" ? parseMoney(typed) : parsePercent(typed);
      if (value === null) r.fail(at("discount"), row.discountKind === "amount" ? "Enter an amount, such as 500.00." : "Enter a percentage from 0 to 100.");
      else if (value > 0) discount = row.discountKind === "amount" ? { kind: "amount", value } : { kind: "percent", bps: value };
      if (discount?.kind === "amount" && qtyMilli && unitPrice !== null && BigInt(discount.value) * 1000n > BigInt(unitPrice) * BigInt(qtyMilli)) r.fail(at("discount"), "The discount is more than the line.");
    }
    return { description, sac, qtyMilli: qtyMilli ?? 1000, unitPrice: unitPrice ?? 0, discount, gstBps: gstBps ?? 0 };
  });

  const rest = { due_days: due_days ?? 0, reference: r.text("reference", 100), notes: r.text("notes", 2000, { lines: true }), terms: r.text("terms", 2000, { lines: true }) };
  if (Object.keys(r.errors).length || !currency || !fx_micro) return { ok: false, errors: r.errors };
  let figures: DocFigures;
  try {
    figures = buildFigures({ currency, fx_micro, place_of_supply, pay_igst: raw.pay_igst === true, lines }, settings, client);
  } catch {
    return { ok: false, errors: { lines: "These amounts are too large." } };
  }
  if (figures.total > MAX_AMOUNT || figures.total_inr > MAX_AMOUNT) return { ok: false, errors: { lines: "The total is more than ₹1,000 crore. Please check the amounts." } };
  return r.done({ ...figures, ...rest });
}

/** Everything that must be sorted out before this can be issued, in plain words. Empty means ready. */
export function issueProblems(doc: { kind: Kind } & Pick<DocFigures, "lines" | "tax_mode" | "total">, settings: Settings, client: Client): string[] {
  const out: string[] = [];
  const missing = [!settings.legal_name && "legal name", !settings.address && "address", !settings.state_code && "state", settings.gst_registered === null && "GST registration (yes or no)", settings.gst_registered && !settings.gstin && "GSTIN"].filter(Boolean);
  if (missing.length) out.push(`Fill in your company's ${missing.join(", ")} in Settings.`);
  // A credit note names the client as the invoice did, so what's missing now doesn't matter.
  const clientMissing = doc.kind === "credit_note" ? [] : [!client.address && "address", client.country === "IN" && !client.state_code && "state"].filter(Boolean);
  if (clientMissing.length) out.push(`Add the client's ${clientMissing.join(" and ")}.`);
  if (doc.total === 0) out.push("The total is zero.");
  if (settings.gst_registered) {
    const at = (bad: (l: DocFigures["lines"][number]) => boolean) => doc.lines.flatMap((l, i) => (bad(l) ? [i + 1] : [])).join(", ");
    const noSac = at((l) => !SAC.test(l.sac));
    if (noSac) out.push(`Add a SAC code to line ${noSac}.`);
    const noRate = at((l) => l.gstBps === 0);
    if (noRate && !doc.tax_mode.endsWith("_lut")) out.push(`Line ${noRate} has 0% GST. GST-free sales need a bill of supply, which this system doesn't make. Ask your CA.`);
    if (doc.kind === "invoice" && doc.tax_mode.endsWith("_lut") && !settings.lut_number) out.push("Add your LUT number in Settings, or choose to charge IGST on this invoice.");
  }
  return out;
}

// ── Credit notes ───────────────────────────────────────────────────────────

/** A credit note form exactly as typed: an amount before GST for each line of the invoice. */
export interface RawCredit {
  reason: string;
  notes: string;
  parts: string[];
}
type CreditFigures = Omit<DocFigures, "lines"> & { lines: CreditLine[] };
/** The invoice's client, currency, rate and GST, with new totals. */
export function creditFigures(invoice: Pick<Doc, "lines" | "currency" | "fx_micro" | "place_of_supply" | "pay_igst" | "tax_mode">, left: CreditLeft[], parts: number[]): CreditFigures {
  const { currency, fx_micro, place_of_supply, pay_igst, tax_mode } = invoice;
  const figures = computeCredit(invoice.lines, left, parts, tax_mode);
  return { currency, fx_micro, place_of_supply, pay_igst, tax_mode, ...figures, total_inr: toInr(figures.total, fx_micro) };
}

export function readCredit(raw: RawCredit, invoice: Doc, left: CreditLeft[]): Read<CreditFigures & { reason: string; notes: string | null }> {
  const r = reader((k) => str(raw[k as "reason" | "notes"]));
  const reason = r.text("reason", 300, { required: "Say why, such as work not done. It's printed on the credit note." }) ?? "";
  if (reason && reason.length < 3) r.fail("reason", "Say a little more.");
  const notes = r.text("notes", 2000, { lines: true });
  const typed = Array.isArray(raw.parts) ? raw.parts : [];
  const parts = left.map((l, i) => {
    const t = str(typed[i]).trim();
    if (!t) return 0;
    const n = parseMoney(t);
    if (n === null) r.fail(`parts.${i}`, "Enter an amount, such as 5000.00.");
    else if (n > l.taxable) r.fail(`parts.${i}`, `At most ${formatMoney(l.taxable, invoice.currency)} is left to credit here.`);
    return n ?? 0;
  });
  if (!Object.keys(r.errors).some((k) => k.startsWith("parts.")) && parts.every((n) => n === 0)) r.fail("parts", "Enter an amount on at least one line.");
  if (Object.keys(r.errors).length) return { ok: false, errors: r.errors };
  return r.done({ ...creditFigures(invoice, left, parts), reason, notes });
}

// ── Payments and refunds ───────────────────────────────────────────────────

/** A payment form exactly as typed. */
export interface RawPayment {
  paid_on: string;
  method: string;
  reference: string;
  notes: string;
  amount: string;
  /** Only for other currencies: rupees that reached the bank, and what the bank kept. */
  bank: string;
  charge: string;
  lines: { invoice: string; amount: string; tds: string }[];
}
export interface PaymentInput {
  currency: Currency;
  paid_on: string;
  method: Method;
  reference: string | null;
  notes: string | null;
  amount: number;
  bank_inr: number;
  charge_inr: number;
  lines: { invoice: string; amount: number; tds: number }[];
}
export type OpenInvoice = { id: string; number: string | null; balance: number };

function moneyReader(raw: RawPayment, currency: Currency, today: string) {
  const r = reader((k) => str(raw[k as keyof RawPayment]));
  const amountOf = (key: string, typed: string, empty: number | null = 0) => r.amount(key, empty, typed);
  const paid_on = r.date("paid_on", today);
  if (!Object.hasOwn(METHODS, str(raw.method))) r.fail("method", "Choose how it was paid.");
  const amount = amountOf("amount", str(raw.amount), null);
  if (amount === null) r.fail("amount", "Enter the amount, such as 12500.00.");
  let bank_inr = amount ?? 0;
  let charge_inr = 0;
  if (currency !== "INR") {
    const bank = amountOf("bank", str(raw.bank), null);
    if (bank === null) r.fail("bank", "Enter the rupees shown on your bank statement.");
    bank_inr = bank ?? 0;
    charge_inr = amountOf("charge", str(raw.charge)) ?? 0;
  }
  const base = { currency, paid_on, method: str(raw.method) as Method, reference: r.text("reference", 100), notes: r.text("notes", 1000, { lines: true, print: false }), amount: amount ?? 0, bank_inr, charge_inr };
  return { r, amountOf, base };
}

export function readPayment(raw: RawPayment, open: OpenInvoice[], currency: Currency, today = todayIst()): Read<PaymentInput> {
  const { r, amountOf, base } = moneyReader(raw, currency, today);
  const lines = (Array.isArray(raw.lines) ? raw.lines : []).flatMap((l) => {
    const id = str(l?.invoice);
    const inv = open.find((o) => o.id === id);
    const amount = amountOf(`${id}.amount`, str(l?.amount)) ?? 0;
    const tds = amountOf(`${id}.tds`, str(l?.tds)) ?? 0;
    if (!amount && !tds) return [];
    if (!inv) {
      r.fail("lines", "One of these invoices can't take a payment any more. Reload the page.");
      return [];
    }
    if (tds && currency !== "INR") r.fail(`${id}.tds`, "TDS is only for invoices in rupees.");
    if (amount + tds > inv.balance) r.fail(`${id}.amount`, `Only ${formatMoney(inv.balance, currency)} is due on this invoice.`);
    return [{ invoice: id, amount, tds }];
  });
  if (new Set(lines.map((l) => l.invoice)).size !== lines.length) r.fail("lines", "The same invoice appears twice.");
  const split = lines.reduce((n, l) => n + l.amount, 0);
  if (!r.errors.amount && split > base.amount) r.fail("amount", `The invoices below add up to ${formatMoney(split, currency)}, which is more than this.`);
  if (!r.errors.amount && !base.amount && !lines.length) r.fail("amount", "Enter the amount received, or the TDS on an invoice below.");
  return r.done({ ...base, lines });
}

export function readRefund(raw: RawPayment, credit: number, currency: Currency, today = todayIst()): Read<PaymentInput> {
  const { r, base } = moneyReader(raw, currency, today);
  if (!r.errors.amount && !base.amount) r.fail("amount", "Enter the amount, such as 12500.00.");
  if (!r.errors.amount && base.amount > credit) r.fail("amount", `Only ${formatMoney(credit, currency)} of this client's credit is unused.`);
  return r.done({ ...base, lines: [] });
}
