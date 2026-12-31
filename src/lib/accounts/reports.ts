/**
 * The one place that works out the reports. Each is a set of tables, and the
 * page and the CSV both come from the same tables, so they can't disagree.
 * Everything is in whole paise and in rupees unless a column says otherwise.
 * Tested in tests/accounts-reports.test.ts.
 */
import { CATEGORIES, BILL_STATES, type Bill, type Category } from "./expenses";
import { stateLabel, type Line, type TaxMode } from "./gst";
import { formatMoney, formatPercent, mulDiv, plainAmount, toInr, type Currency } from "./money";
import { MONTH_NAMES } from "./periods";
import { docHref, fmtDate, KINDS } from "./types";

export const REPORTS = {
  overdue: { title: "Overdue by age", about: "What clients owe today, by how late it is.", dated: false },
  sales: { title: "Sales", about: "Every issued invoice and credit note, with its GST.", dated: true },
  expenses: { title: "Expenses", about: "Every bill and expense, by category.", dated: true },
  gst: { title: "GST summary", about: "GST on sales, GST you marked as claimable, and the difference.", dated: true },
  profit: { title: "Profit and loss", about: "Sales less expenses, both without GST that goes to or comes back from the government.", dated: true },
} as const;
export type ReportName = keyof typeof REPORTS;
export const isReport = (v: string): v is ReportName => Object.hasOwn(REPORTS, v);

export interface Column {
  key: string;
  label: string;
  /** How a cell is shown. "rate" is hundredths of a percent; "foreign" is an amount in the row's own currency. */
  type?: "text" | "date" | "money" | "rate" | "count" | "foreign";
  /** Left off the page to keep the table narrow. */
  csvOnly?: boolean;
}
export type Cell = string | number | null;
export interface Table {
  title: string;
  note?: string;
  columns: Column[];
  rows: { cells: Cell[]; href?: string }[];
  total?: Cell[];
  empty?: string;
}
export interface Report {
  tables: Table[];
  notes: string[];
}

/** An issued invoice or credit note, with its lines. */
export interface SaleDoc {
  id: string;
  kind: "invoice" | "credit_note";
  number: string;
  issue_date: string;
  currency: Currency;
  fx_micro: number;
  tax_mode: TaxMode;
  place_of_supply: string | null;
  lines: Pick<Line, "sac" | "gstBps" | "taxable" | "cgst" | "sgst" | "igst">[];
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  total_inr: number;
  against_number: string | null;
  /** As named on the issued copy. */
  client: { name: string; gstin: string | null };
}
export type BillFact = Pick<Bill, "id" | "vendor" | "vendor_gstin" | "category" | "bill_number" | "bill_date" | "due_date" | "description" | "currency" | "amount" | "cgst" | "sgst" | "igst" | "total" | "total_inr" | "claim" | "reverse_charge" | "paid" | "balance" | "state">;
export interface DueInvoice {
  id: string;
  number: string | null;
  issue_date: string | null;
  due_date: string | null;
  client_id: string;
  name: string;
  currency: Currency;
  balance: number;
  balance_inr: number;
}

const sum = <T>(list: T[], of: (x: T) => number) => list.reduce((n, x) => n + of(x), 0);
/** Share an amount out by weight, in whole paise that always add back up to it. */
export function spread(total: number, weights: number[]) {
  const all = sum(weights, (w) => w);
  if (!all) return weights.map((_, i) => (i === 0 ? total : 0));
  let [run, done] = [0, 0];
  return weights.map((w) => {
    run += w;
    const next = mulDiv(total, run, all);
    const part = next - done;
    done = next;
    return part;
  });
}
const groupBy = <T, K>(list: T[], key: (x: T) => K) => {
  const out = new Map<K, T[]>();
  for (const x of list) out.set(key(x), [...(out.get(key(x)) ?? []), x]);
  return out;
};
const monthOf = (date: string) => `${MONTH_NAMES[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
const money = (key: string, label: string, more: Partial<Column> = {}): Column => ({ key, label, type: "money", ...more });
const text = (key: string, label: string, more: Partial<Column> = {}): Column => ({ key, label, ...more });

// ── Overdue by age ─────────────────────────────────────────────────────────

const AGES = [["Not due yet", 0], ["1 to 30 days late", 30], ["31 to 60 days late", 60], ["61 to 90 days late", 90], ["More than 90 days late", Infinity]] as const;
const AGE_KEYS = ["d0", "d1", "d31", "d61", "d91"];
export function agingReport(due: DueInvoice[], today: string): Report {
  const list = due
    .map((d) => {
      const late = Math.max(0, Math.round((Date.parse(today) - Date.parse(d.due_date ?? today)) / 864e5));
      return { ...d, late, age: AGES.findIndex(([, most]) => late <= most) };
    })
    .sort((a, b) => b.late - a.late || a.name.localeCompare(b.name, "en"));
  const owed = (rows: typeof list) => sum(rows, (r) => r.balance_inr);
  const byAge = (rows: typeof list) => AGES.map((_, i) => owed(rows.filter((r) => r.age === i)));
  return {
    notes: ["As of today, in rupees. Invoices in another currency use the rate on the invoice."],
    tables: [
      { title: "By age", columns: [text("age", "Age"), { key: "count", label: "Invoices", type: "count" }, money("owed", "Owed")], rows: AGES.map(([label], i) => ({ cells: [label, list.filter((r) => r.age === i).length, owed(list.filter((r) => r.age === i))] })), total: ["Total", list.length, owed(list)] },
      {
        title: "By client", empty: "Nobody owes anything right now.", columns: [text("client", "Client"), ...AGES.map(([label], i) => money(AGE_KEYS[i]!, label.replace(" days late", " days").replace("More than", "Over"))), money("owed", "Total")],
        rows: [...groupBy(list, (r) => r.client_id).values()].map((rows) => ({ cells: [rows[0]!.name, ...byAge(rows), owed(rows)] })), total: ["Total", ...byAge(list), owed(list)],
      },
      {
        title: "Invoices", empty: "Nobody owes anything right now.",
        columns: [text("client", "Client"), text("number", "Invoice"), { key: "issued", label: "Date", type: "date", csvOnly: true }, { key: "due", label: "Due", type: "date" }, { key: "late", label: "Days late", type: "count" }, text("currency", "Currency", { csvOnly: true }), { key: "balance", label: "Owed in that currency", type: "foreign", csvOnly: true }, money("owed", "Owed")],
        rows: list.map((r) => ({ href: docHref({ kind: "invoice", id: r.id }), cells: [r.name, r.number, r.issue_date, r.due_date, r.late, r.currency, r.balance, r.balance_inr] })), total: ["Total", null, null, null, null, null, null, owed(list)],
      },
    ],
  };
}

// ── Sales ──────────────────────────────────────────────────────────────────

/** A document in rupees: credit notes are negative. GST and total are the same figures the overview uses, and the rest is what remains. */
function inRupees(d: SaleDoc) {
  const sign = d.kind === "credit_note" ? -1 : 1;
  const tax = toInr(d.cgst + d.sgst + d.igst, d.fx_micro);
  const [cgst, sgst, igst] = spread(tax, [d.cgst, d.sgst, d.igst]) as [number, number, number];
  const taxable = d.total_inr - tax;
  const lines = { taxable: spread(taxable, d.lines.map((l) => l.taxable)), cgst: spread(cgst, d.lines.map((l) => l.cgst)), sgst: spread(sgst, d.lines.map((l) => l.sgst)), igst: spread(igst, d.lines.map((l) => l.igst)) };
  return {
    d, taxable: sign * taxable, cgst: sign * cgst, sgst: sign * sgst, igst: sign * igst, tax: sign * tax, total: sign * d.total_inr,
    lines: d.lines.map((l, i) => ({ sac: l.sac, rate: l.gstBps, taxable: sign * lines.taxable[i]!, cgst: sign * lines.cgst[i]!, sgst: sign * lines.sgst[i]!, igst: sign * lines.igst[i]! })),
  };
}
type Rupees = Record<"taxable" | "cgst" | "sgst" | "igst", number>;
const four = (x: Rupees[]) => (["taxable", "cgst", "sgst", "igst"] as const).map((k) => sum(x, (r) => r[k])) as [number, number, number, number];
const TAX_COLUMNS = [money("taxable", "Before GST"), money("cgst", "CGST"), money("sgst", "SGST"), money("igst", "IGST")];

export function salesReport(docs: SaleDoc[]): Report {
  const list = docs.map(inRupees);
  const totals = (x: typeof list) => [...four(x), sum(x, (r) => r.total)];
  return {
    notes: ["Issued invoices and credit notes, by date, in rupees. Cancelled ones and drafts are left out."],
    tables: [
      { title: "By month", empty: "Nothing was issued in this period.", columns: [text("month", "Month"), ...TAX_COLUMNS, money("total", "Total")], rows: [...groupBy(list, (r) => monthOf(r.d.issue_date))].map(([m, x]) => ({ cells: [m, ...totals(x)] })), total: ["Total", ...totals(list)] },
      {
        title: "Invoices and credit notes", empty: "Nothing was issued in this period.",
        columns: [
          { key: "date", label: "Date", type: "date" }, text("number", "Number"), text("type", "Type", { csvOnly: true }), text("against", "Against invoice", { csvOnly: true }), text("client", "Client"), text("gstin", "Client GSTIN", { csvOnly: true }), text("place", "Place of supply", { csvOnly: true }),
          text("currency", "Currency", { csvOnly: true }), { key: "foreign", label: "Total in that currency", type: "foreign", csvOnly: true }, ...TAX_COLUMNS, money("total", "Total"),
        ],
        rows: list.map((r) => ({
          href: docHref(r.d),
          cells: [r.d.issue_date, r.d.number, KINDS[r.d.kind].one, r.d.against_number, r.d.client.name, r.d.client.gstin, r.d.place_of_supply ? stateLabel(r.d.place_of_supply) : null, r.d.currency, Math.sign(r.total) * r.d.total, r.taxable, r.cgst, r.sgst, r.igst, r.total],
        })),
        total: ["Total", null, null, null, null, null, null, null, null, ...totals(list)],
      },
    ],
  };
}

// ── Expenses ───────────────────────────────────────────────────────────────

const gstOf = (b: BillFact) => b.cgst + b.sgst + b.igst; // bills in other currencies have none
const claimable = (b: BillFact) => (b.claim ? gstOf(b) : 0);
const costOf = (b: BillFact) => b.total_inr - claimable(b);
const billHref = (b: BillFact) => `/admin/accounts/expenses/${b.id}`;
const inOrder = Object.keys(CATEGORIES) as Category[];

export function expensesReport(bills: BillFact[]): Report {
  const totals = (x: BillFact[]) => [sum(x, (b) => b.total_inr), sum(x, claimable), sum(x, costOf)];
  const used = inOrder.filter((c) => bills.some((b) => b.category === c));
  return {
    notes: ["Bills and expenses by the date on the bill, paid or not, in rupees. Cancelled ones are left out."],
    tables: [
      { title: "By category", empty: "No expenses in this period.", columns: [text("category", "Category"), money("total", "Total with GST"), money("claimable", "GST claimable"), money("cost", "Cost to you")], rows: used.map((c) => ({ cells: [CATEGORIES[c], ...totals(bills.filter((b) => b.category === c))] })), total: ["Total", ...totals(bills)] },
      {
        title: "Bills and expenses", empty: "No expenses in this period.",
        columns: [
          { key: "date", label: "Date", type: "date" }, text("vendor", "Vendor"), text("gstin", "Vendor GSTIN", { csvOnly: true }), text("number", "Bill number", { csvOnly: true }), text("description", "For"), text("category", "Category"), { key: "due", label: "Due", type: "date", csvOnly: true },
          text("currency", "Currency", { csvOnly: true }), { key: "foreign", label: "Total in that currency", type: "foreign", csvOnly: true }, money("before", "Before GST", { csvOnly: true }), money("cgst", "CGST", { csvOnly: true }), money("sgst", "SGST", { csvOnly: true }), money("igst", "IGST", { csvOnly: true }),
          text("claim", "GST claimable", { csvOnly: true }), text("reverse", "Reverse charge", { csvOnly: true }), text("status", "Status"), { key: "left", label: "Left to pay in that currency", type: "foreign", csvOnly: true }, money("total", "Total"),
        ],
        rows: bills.map((b) => ({
          href: billHref(b),
          cells: [b.bill_date, b.vendor, b.vendor_gstin, b.bill_number, b.description, CATEGORIES[b.category], b.due_date, b.currency, b.total, b.total_inr - gstOf(b), b.cgst, b.sgst, b.igst, b.claim ? "Yes" : "No", b.reverse_charge ? "Yes" : "No", BILL_STATES[b.state], b.balance, b.total_inr],
        })),
        total: ["Total", null, null, null, null, null, null, null, null, sum(bills, (b) => b.total_inr - gstOf(b)), sum(bills, (b) => b.cgst), sum(bills, (b) => b.sgst), sum(bills, (b) => b.igst), null, null, null, null, sum(bills, (b) => b.total_inr)],
      },
    ],
  };
}

// ── GST summary ────────────────────────────────────────────────────────────

const billTable = (title: string, note: string, bills: BillFact[]): Table => ({
  title, note, columns: [{ key: "date", label: "Date", type: "date" }, text("vendor", "Vendor"), text("gstin", "Vendor GSTIN", { csvOnly: true }), text("number", "Bill number"), text("description", "For"), money("gst", "GST on the bill"), money("total", "Total")],
  rows: bills.map((b) => ({ href: billHref(b), cells: [b.bill_date, b.vendor, b.vendor_gstin, b.bill_number, b.description, gstOf(b), b.total_inr] })), total: ["Total", null, null, null, null, sum(bills, gstOf), sum(bills, (b) => b.total_inr)],
});

export function gstReport(docs: SaleDoc[], bills: BillFact[], registered: boolean): Report {
  if (!registered && !docs.some((d) => d.tax_mode !== "none")) return { tables: [], notes: ["Your company isn't registered for GST in Settings, so there is nothing to show."] };
  const lines = docs.flatMap((d) => inRupees(d).lines.map((l) => ({ ...l, mode: d.tax_mode })));
  const taxed = lines.filter((l) => l.mode !== "none" && !l.mode.endsWith("_lut"));
  const grouped = (list: typeof lines, key: (l: (typeof lines)[number]) => string) => [...groupBy(list, key)].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, x]) => x);
  const bySac = (list: typeof lines, title: string): Table => ({ title, columns: [text("sac", "SAC"), money("taxable", "Value")], rows: grouped(list, (l) => l.sac).map((x) => ({ cells: [x[0]!.sac, four(x)[0]] })), total: ["Total", four(list)[0]] });
  const withTax = ([, c, s, i]: [number, number, number, number]) => [c, s, i, c + s + i];
  const out = withTax(four(taxed));
  const mine = bills.filter((b) => b.claim);
  const back = [sum(mine, (b) => b.cgst), sum(mine, (b) => b.sgst), sum(mine, (b) => b.igst), sum(mine, gstOf)];
  const lut = lines.filter((l) => l.mode.endsWith("_lut"));
  const none = lines.filter((l) => l.mode === "none");
  const notClaimed = bills.filter((b) => gstOf(b) > 0 && !b.claim);
  const reverse = bills.filter((b) => b.reverse_charge);
  const heads = [money("cgst", "CGST"), money("sgst", "SGST"), money("igst", "IGST"), money("tax", "Total GST")];
  return {
    notes: ["This is a summary for your CA, not a GST return. It uses invoice and bill dates, in rupees.", "The difference is a simple subtraction. Your CA decides what can really be claimed, and which GST can be set off against which."],
    tables: [
      { title: "Summary", columns: [text("what", ""), ...heads], rows: [{ cells: ["GST on sales, after credit notes", ...out] }, { cells: ["Less GST marked as claimable", ...back.map((n) => 0 - n)] }, { cells: ["Difference", ...out.map((n, i) => n - back[i]!)] }] },
      {
        title: "GST on sales", empty: "No GST was charged in this period.", columns: [text("sac", "SAC"), { key: "rate", label: "Rate", type: "rate" }, money("taxable", "Before GST"), ...heads],
        rows: grouped(taxed, (l) => `${l.sac}|${String(l.rate).padStart(5, "0")}`).map((x) => ({ cells: [x[0]!.sac, x[0]!.rate, four(x)[0], ...withTax(four(x))] })), total: ["Total", null, four(taxed)[0], ...out],
      },
      ...(lut.length ? [bySac(lut, "Exports and SEZ sales under LUT, no GST charged")] : []),
      ...(none.length ? [bySac(none, "Sales made without GST")] : []),
      ...(notClaimed.length ? [billTable("GST paid but not marked as claimable", "If any of this can be claimed, open the bill and tick it.", notClaimed)] : []),
      ...(reverse.length ? [billTable("Reverse charge bills", "You may owe GST on these yourself. It isn't worked out here and isn't in the summary: ask your CA.", reverse)] : []),
    ],
  };
}

// ── Profit and loss ────────────────────────────────────────────────────────

/** `charges` is what banks kept from clients' payments, in rupees. */
export function profitReport(docs: SaleDoc[], bills: BillFact[], charges: number): Report {
  const sales = sum(docs, (d) => inRupees(d).taxable);
  const costs = inOrder.flatMap((c) => {
    const n = sum(bills.filter((b) => b.category === c), costOf) + (c === "bank" ? charges : 0);
    return n ? [{ what: CATEGORIES[c], n }] : [];
  });
  const spent = sum(costs, (c) => c.n);
  const profit = sales - spent;
  return {
    notes: [
      "Uses the dates on invoices and bills, not the dates they were paid. In rupees.",
      "Sales are after credit notes and without GST. GST you marked as claimable isn't counted as a cost; other GST you paid is.",
      "TDS that clients deduct isn't a cost here, because it counts towards your income tax. Depreciation, income tax and changes in exchange rates are left out. Your CA's final figures can differ.",
    ],
    tables: [{ title: "Profit and loss", columns: [text("what", ""), money("amount", "Amount")], rows: [{ cells: ["Sales, without GST", sales] }, ...costs.map((c) => ({ cells: [c.what, -c.n] })), { cells: ["Total expenses", 0 - spent] }], total: [profit < 0 ? "Loss" : "Profit", profit] }],
  };
}

// ── On the page, and as CSV ────────────────────────────────────────────────────────────────────

/** A cell as the page shows it. The word "Total" can sit under a column of dates. */
export function cellText(v: Cell | undefined, c: Column) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return c.type === "date" && /^\d{4}-\d\d-\d\d$/.test(v) ? fmtDate(v) : v;
  if (c.type === "money") return v < 0 ? `−${formatMoney(-v)}` : formatMoney(v);
  return c.type === "rate" ? formatPercent(v) : String(v);
}

function csvText(v: string) {
  // A name that starts like a formula must stay text when a spreadsheet opens it.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function csvCell(v: Cell | undefined, c: Column) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return csvText(v);
  if (c.type === "money" || c.type === "foreign") return `${v < 0 ? "-" : ""}${plainAmount(Math.abs(v))}`;
  return c.type === "rate" ? formatPercent(v) : String(v);
}
/** Every table one under the other, with plain numbers. The mark at the start makes Excel read ₹ and Indian names properly. */
export function csvOf(report: Report, heading: string[]) {
  const row = (cells: string[]) => cells.join(",");
  const lines = [...heading, ...report.notes].map(csvText);
  for (const t of report.tables) {
    lines.push("", csvText(t.title), ...(t.note ? [csvText(t.note)] : []), row(t.columns.map((c) => csvText(c.label))));
    for (const r of t.rows) lines.push(row(t.columns.map((c, i) => csvCell(r.cells[i], c))));
    if (t.total) lines.push(row(t.columns.map((c, i) => csvCell(t.total![i], c))));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
