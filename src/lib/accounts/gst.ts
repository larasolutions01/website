/**
 * The one place that works out GST and document totals. Pure and tested
 * (tests/accounts-money.test.ts). Rates and SAC codes always come from the
 * person's settings or typing; none are assumed here.
 */
import { mulDiv } from "./money";

/** GST state codes (the first two digits of a GSTIN). */
export const STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi",
  "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha",
  "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra",
  "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
};
export const stateLabel = (code: string | null | undefined) => (code && STATES[code] ? `${STATES[code]} (${code})` : "Not set");
/** Union territories without a legislature charge UTGST in place of SGST, at the same rate. */
export const stateTaxName = (code: string | null | undefined) => (["04", "26", "31", "35", "38", "97"].includes(code ?? "") ? "UTGST" : "SGST");

const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** Shape and check digit of a GSTIN. */
export function checkGstin(g: string) {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = CHARS.indexOf(g[i]!) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36] === g[14];
}
/** What's wrong with a GSTIN for this state, or null. */
export function gstinProblem(gstin: string, state: string | null) {
  if (!checkGstin(gstin)) return "That GSTIN isn't valid. Check each character.";
  if (gstin.slice(0, 2) !== state) return "The GSTIN's first two digits don't match the state.";
  return null;
}

export const TAX_MODES = ["none", "intra", "inter", "export_lut", "export_igst", "sez_lut", "sez_igst"] as const;
export type TaxMode = (typeof TAX_MODES)[number];

/** Which GST applies. `payIgst` is the choice for exports and SEZ: pay IGST, or supply under an LUT. */
export function taxModeFor(o: { registered: boolean; companyState: string | null; country: string; sez: boolean; placeOfSupply: string | null; payIgst: boolean }): TaxMode {
  if (!o.registered) return "none";
  if (o.country !== "IN") return o.payIgst ? "export_igst" : "export_lut";
  if (o.sez) return o.payIgst ? "sez_igst" : "sez_lut";
  return o.placeOfSupply === o.companyState ? "intra" : "inter";
}
/** Wording Rule 46 requires on export and SEZ invoices. */
export const ENDORSEMENT: Partial<Record<TaxMode, string>> = {
  export_igst: "SUPPLY MEANT FOR EXPORT/SUPPLY TO SEZ UNIT OR SEZ DEVELOPER FOR AUTHORISED OPERATIONS ON PAYMENT OF INTEGRATED TAX",
  export_lut: "SUPPLY MEANT FOR EXPORT/SUPPLY TO SEZ UNIT OR SEZ DEVELOPER FOR AUTHORISED OPERATIONS UNDER BOND OR LETTER OF UNDERTAKING WITHOUT PAYMENT OF INTEGRATED TAX",
};
ENDORSEMENT.sez_igst = ENDORSEMENT.export_igst;
ENDORSEMENT.sez_lut = ENDORSEMENT.export_lut;

export type Discount = { kind: "percent"; bps: number } | { kind: "amount"; value: number } | null;
export interface LineInput {
  description: string;
  sac: string;
  qtyMilli: number;
  unitPrice: number;
  discount: Discount;
  gstBps: number;
}
export interface Line extends LineInput {
  gross: number;
  discountAmount: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}
export interface Totals {
  gross: number;
  discount: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}

/** Line and document totals. Each tax is rounded to the nearest paisa on each line, then added up. */
export function computeDocument(input: LineInput[], mode: TaxMode): Totals & { lines: Line[] } {
  const lines = input.map((l): Line => {
    const gross = mulDiv(l.unitPrice, l.qtyMilli, 1000);
    const discountAmount = !l.discount ? 0 : l.discount.kind === "percent" ? mulDiv(gross, l.discount.bps, 10_000) : l.discount.value;
    if (discountAmount > gross) throw new Error("A discount can't be more than the line amount");
    const taxable = gross - discountAmount;
    const half = mode === "intra" ? mulDiv(taxable, l.gstBps, 20_000) : 0;
    const igst = mode === "inter" || mode === "export_igst" || mode === "sez_igst" ? mulDiv(taxable, l.gstBps, 10_000) : 0;
    return { ...l, gross, discountAmount, taxable, cgst: half, sgst: half, igst, total: taxable + half + half + igst };
  });
  const sum = (k: "gross" | "discountAmount" | "taxable" | "cgst" | "sgst" | "igst" | "total") => lines.reduce((n, l) => n + l[k], 0);
  return { lines, gross: sum("gross"), discount: sum("discountAmount"), taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), total: sum("total") };
}

/** One line of a credit note. `of` is which line of the invoice it reduces, counted from 0. */
export interface CreditLine extends Line {
  of: number;
}
export type CreditLeft = Pick<Line, "taxable" | "cgst" | "sgst" | "igst">;
/** What can still be credited on each line of an invoice, after the credit notes already issued. */
export const creditLeft = (invoice: Line[], notes: CreditLine[][]): CreditLeft[] =>
  invoice.map((l, i) => {
    const used = notes.flat().filter((n) => n.of === i);
    const left = (k: keyof CreditLeft) => l[k] - used.reduce((n, u) => n + u[k], 0);
    return { taxable: left("taxable"), cgst: left("cgst"), sgst: left("sgst"), igst: left("igst") };
  });

/**
 * Credit note totals from an amount before GST for each invoice line (0 = none).
 * GST follows the invoice's own rate. Crediting all that is left of a line takes
 * back exactly the tax that is left, so several part credits never drift from the invoice.
 */
export function computeCredit(invoice: Line[], left: CreditLeft[], parts: number[], mode: TaxMode): Totals & { lines: CreditLine[] } {
  const lines = invoice.flatMap((l, of): CreditLine[] => {
    const taxable = parts[of] ?? 0;
    const room = left[of]!;
    if (!taxable) return [];
    if (taxable < 0 || taxable > room.taxable) throw new Error("A credit can't be more than is left on the line");
    const typed: LineInput = { description: l.description, sac: l.sac, qtyMilli: 1000, unitPrice: taxable, discount: null, gstBps: l.gstBps };
    const [full] = computeDocument([typed], mode).lines;
    const all = taxable === room.taxable;
    const [cgst, sgst, igst] = (["cgst", "sgst", "igst"] as const).map((k) => (all ? room[k] : Math.min(full![k], room[k]))) as [number, number, number];
    return [{ ...full!, cgst, sgst, igst, total: taxable + cgst + sgst + igst, of }];
  });
  const sum = (k: "taxable" | "cgst" | "sgst" | "igst" | "total") => lines.reduce((n, l) => n + l[k], 0);
  return { lines, gross: sum("taxable"), discount: 0, taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), total: sum("total") };
}

/** Tax by SAC and rate, for the table under the invoice lines. */
export function taxSummary(lines: Line[]) {
  const out = new Map<string, { sac: string; gstBps: number; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const l of lines) {
    const k = `${l.sac}|${l.gstBps}`;
    const row = out.get(k) ?? { sac: l.sac, gstBps: l.gstBps, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    for (const f of ["taxable", "cgst", "sgst", "igst"] as const) row[f] += l[f];
    out.set(k, row);
  }
  return [...out.values()];
}
