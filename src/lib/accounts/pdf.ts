/**
 * Draws a quote, proforma or invoice as an A4 PDF from its saved figures: it
 * never adds anything up. jsPDF and the font are passed in, so the browser loads
 * them only when needed and tests run the same code. Contents follow Rule 46 of
 * the CGST Rules (see docs/ADMIN.md).
 */
import type { jsPDF as JsPDF, jsPDFOptions } from "jspdf";
import { ENDORSEMENT, stateLabel, stateTaxName, taxSummary, type Line } from "./gst";
import { amountInWords, formatAmount, formatMoney, formatPercent, formatQty, formatRate, toInr } from "./money";
import { fmtDate, KINDS, type Doc } from "./types";

type JsPDFCtor = new (options?: jsPDFOptions) => JsPDF;
export interface PdfAssets {
  /** Noto Sans, base64. The built-in PDF fonts have no ₹. */
  fonts: { regular: string; bold: string };
  logoDataUrl?: string;
}

const INK = "#0b1730";
const MUTED = "#5f6880";
const LINE = "#d9dee8";
const TINT = "#f3f6fc";
const RED = "#d6363b";
const M = 14;
const PT = 0.3528; // mm per point

/** "9%" for half of 18%. Display only. */
const halfRate = (bps: number) => `${Number((bps / 200).toFixed(4))}%`;
export const countryName = (code: string) => new Intl.DisplayNames("en", { type: "region" }).of(code) ?? code;

export function pdfTitle(d: Pick<Doc, "kind">, registered: boolean) {
  return d.kind === "quote" ? "QUOTATION" : d.kind === "proforma" ? "PROFORMA INVOICE" : registered ? "TAX INVOICE" : "INVOICE";
}
export const pdfFileName = (d: Pick<Doc, "number" | "kind" | "status">) =>
  `${d.number ? d.number.replaceAll("/", "-") : `draft-${d.kind}`}${d.status === "cancelled" ? "-cancelled" : ""}.pdf`;

export function renderDocument(JsPDFClass: JsPDFCtor, d: Doc, { fonts, logoDataUrl }: PdfAssets) {
  const co = d.company_snapshot;
  const to = d.client_snapshot;
  if (!co || !to) throw new Error("The document has no company or client details");
  const gst = d.tax_mode !== "none";
  const lut = d.tax_mode === "export_lut" || d.tax_mode === "sez_lut";
  const taxed = gst && !lut;
  const stateTax = stateTaxName(d.place_of_supply);
  const title = pdfTitle(d, gst);

  const doc = new JsPDFClass({ unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: `${title} ${d.number ?? "draft"}`, author: co.legal_name ?? "", creator: "LARA Accounts" });
  for (const [style, data] of [["normal", fonts.regular], ["bold", fonts.bold]] as const) {
    doc.addFileToVFS(`noto-${style}.ttf`, data);
    doc.addFont(`noto-${style}.ttf`, "noto", style);
  }
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const R = W - M;
  const BOTTOM = H - 16;
  let y = M;

  const font = (size: number, bold = false, color = INK) => {
    doc.setFont("noto", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(color);
  };
  const wrap = (s: string, width: number) => doc.splitTextToSize(s, width) as string[];
  const lineH = (size: number) => size * PT * 1.32;
  /** Wrapped text from (x, top). Returns the y below it. */
  const block = (s: string, x: number, top: number, width: number, size = 8.5, bold = false, color = INK) => {
    font(size, bold, color);
    for (const l of wrap(s, width)) {
      doc.text(l, x, top + size * PT);
      top += lineH(size);
    }
    return top;
  };
  /** One right-aligned value, made smaller if it would not fit. */
  const right = (s: string, x: number, base: number, width: number, size = 8.5, bold = false, color = INK) => {
    font(size, bold, color);
    const w = doc.getTextWidth(s);
    if (w > width) doc.setFontSize((size * width) / w);
    doc.text(s, x, base, { align: "right" });
  };
  const newPage = () => {
    doc.addPage();
    y = M;
  };
  const need = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };
  const rule = (at: number, x1 = M, x2 = R) => {
    doc.setDrawColor(LINE);
    doc.setLineWidth(0.25);
    doc.line(x1, at, x2, at);
  };

  // ── Company and title ──
  const mid = W / 2 + 6;
  let left = y;
  if (logoDataUrl) {
    const p = doc.getImageProperties(logoDataUrl);
    const k = Math.min(48 / p.width, 18 / p.height);
    doc.addImage(logoDataUrl, p.fileType, M, left, p.width * k, p.height * k);
    left += p.height * k + 3;
  }
  left = block(co.legal_name ?? "", M, left, mid - M - 8, 13, true);
  if (co.trade_name && co.trade_name !== co.legal_name) left = block(`Trade name: ${co.trade_name}`, M, left, mid - M - 8);
  const place = (a: { address: string | null; city: string | null; postal_code: string | null; state_code: string | null }, country = "IN") =>
    [a.address, [a.city, a.postal_code].filter(Boolean).join(" "), country === "IN" ? a.state_code && stateLabel(a.state_code) : countryName(country)].filter(Boolean).join("\n");
  left = block(place(co), M, left + 0.6, mid - M - 8, 8.5, false, MUTED);
  if (gst && co.gstin) left = block(`GSTIN: ${co.gstin}`, M, left + 0.6, mid - M - 8, 8.5, true);
  if (co.pan) left = block(`PAN: ${co.pan}`, M, left, mid - M - 8);
  const contact = [co.email, co.phone, co.website].filter(Boolean).join("  •  ");
  if (contact) left = block(contact, M, left, mid - M - 8, 8, false, MUTED);

  let rt = y;
  right(title, R, rt + 16 * PT, R - mid, 16, true);
  rt += lineH(16);
  if (d.kind === "invoice" && gst) {
    right("ORIGINAL FOR RECIPIENT", R, rt + 7.5 * PT, R - mid, 7.5, false, MUTED);
    rt += lineH(7.5);
  }
  if (d.status !== "issued") {
    const mark = d.status === "draft" ? "DRAFT – not issued" : `CANCELLED${d.cancelled_at ? ` on ${fmtDate(new Date(Date.parse(d.cancelled_at) + 19_800_000).toISOString())}` : ""}`;
    right(mark, R, rt + 10 * PT, R - mid, 10, true, RED);
    rt += lineH(10);
  }
  rt += 2;
  const noun = d.kind === "quote" ? "Quote" : d.kind === "proforma" ? "Proforma" : "Invoice";
  const facts: [string, string][] = [
    [`${noun} number`, d.number ?? "Given on issue"],
    [`${noun} date`, d.issue_date ? fmtDate(d.issue_date) : "Day of issue"],
    [KINDS[d.kind].due, d.due_date ? fmtDate(d.due_date) : `${d.due_days} days from issue`],
  ];
  if (d.reference) facts.push(["Reference", d.reference]);
  if (gst) {
    facts.push(["Place of supply", to.country === "IN" ? stateLabel(d.place_of_supply) : "Outside India"]);
    if (to.country !== "IN") facts.push(["Destination", countryName(to.country)]);
    if (d.kind === "invoice") facts.push(["Reverse charge", "No"]);
    if (lut && co.lut_number) facts.push(["LUT number", co.lut_number]);
  }
  for (const [k, v] of facts) {
    font(8.5, false, MUTED);
    doc.text(k, mid, rt + 8.5 * PT);
    font(8.5, true);
    const vs = wrap(v, R - mid - 32);
    vs.forEach((l, i) => doc.text(l, R, rt + 8.5 * PT + i * lineH(8.5), { align: "right" }));
    rt += vs.length * lineH(8.5) + 0.7;
  }
  y = Math.max(left, rt) + 4;
  rule(y);
  y += 4;

  // ── Client ──
  y = block(d.kind === "quote" ? "Prepared for" : "Bill to", M, y, 100, 7.5, false, MUTED);
  y = block(to.name, M, y, R - M, 10.5, true);
  if (to.contact_name) y = block(to.contact_name, M, y, R - M);
  y = block(place(to, to.country), M, y, R - M, 8.5, false, MUTED);
  if (gst && to.gstin) y = block(`GSTIN: ${to.gstin}`, M, y, R - M, 8.5, true);
  y += 5;

  // ── Lines ──
  const unit = d.currency === "INR" ? "₹" : d.currency;
  type Col = { head: string; w: number; value: (l: Line, i: number) => string; left?: boolean };
  const cols: Col[] = [
    { head: "#", w: 8, left: true, value: (_l, i) => String(i + 1) },
    { head: "Description", w: 0, left: true, value: () => "" },
    ...(gst ? [{ head: "SAC", w: 16, value: (l: Line) => l.sac || "–" }] : []),
    { head: "Qty", w: 16, value: (l) => formatQty(l.qtyMilli) },
    { head: `Rate (${unit})`, w: 27, value: (l) => formatAmount(l.unitPrice, d.currency) },
    ...(taxed ? [{ head: "GST", w: 13, value: (l: Line) => formatPercent(l.gstBps) }] : []),
    { head: `${gst ? "Taxable value" : "Amount"} (${unit})`, w: 34, value: (l) => formatAmount(l.taxable, d.currency) },
  ];
  cols[1]!.w = R - M - cols.reduce((n, c) => n + c.w, 0);
  const tableHead = () => {
    doc.setFillColor(TINT);
    doc.rect(M, y, R - M, 7, "F");
    let x = M;
    for (const c of cols) {
      if (c.left) {
        font(7.5, true, MUTED);
        doc.text(c.head, x + 2, y + 4.6);
      } else right(c.head, x + c.w - 2, y + 4.6, c.w - 3, 7.5, true, MUTED);
      x += c.w;
    }
    y += 8.5;
  };
  need(24);
  tableHead();
  d.lines.forEach((l, i) => {
    font(8.5);
    const text = wrap(l.description, cols[1]!.w - 4);
    const off = l.discountAmount ? `Less discount${l.discount?.kind === "percent" ? ` ${formatPercent(l.discount.bps)}` : ""}: ${formatAmount(l.discountAmount, d.currency)} from ${formatAmount(l.gross, d.currency)}` : "";
    // Long descriptions carry on over the page; the figures stay on the first row.
    if (y + Math.min(text.length, 3) * lineH(8.5) + 4 > BOTTOM) {
      newPage();
      tableHead();
    }
    let x = M;
    for (const c of cols) {
      if (c.left) {
        font(8.5, false, MUTED);
        doc.text(c.value(l, i), x + 2, y + 8.5 * PT);
      } else right(c.value(l, i), x + c.w - 2, y + 8.5 * PT, c.w - 3);
      x += c.w;
    }
    const cell = (s: string, size: number, color = INK) => {
      if (y + lineH(size) > BOTTOM) {
        newPage();
        tableHead();
      }
      font(size, false, color);
      doc.text(s, M + cols[0]!.w + 2, y + size * PT);
      y += lineH(size);
    };
    text.forEach((s) => cell(s, 8.5));
    font(7.5);
    if (off) wrap(off, cols[1]!.w - 4).forEach((s) => cell(s, 7.5, MUTED));
    y += 1.5;
    rule(y);
    y += 2;
  });

  // ── Totals ──
  const money = (n: number) => formatMoney(n, d.currency);
  const rows: [string, string][] = [];
  if (d.discount) rows.push(["Subtotal", money(d.gross)], ["Discount", `-${money(d.discount)}`]);
  if (gst) rows.push(["Taxable value", money(d.taxable)]);
  if (d.tax_mode === "intra") rows.push(["CGST", money(d.cgst)], [stateTax, money(d.sgst)]);
  else if (taxed) rows.push(["IGST", money(d.igst)]);
  else if (lut) rows.push(["IGST", "Nil (under LUT)"]);
  need(rows.length * 5 + 24);
  y += 2;
  const tx = W / 2 + 4;
  for (const [k, v] of rows) {
    font(8.5, false, MUTED);
    doc.text(k, tx, y + 3);
    right(v, R - 2, y + 3, R - tx - 34);
    y += 5;
  }
  doc.setFillColor(TINT);
  doc.rect(tx - 3, y, R - tx + 3, 9, "F");
  font(10.5, true);
  doc.text("Total", tx, y + 6);
  right(money(d.total), R - 2, y + 6, R - tx - 18, 10.5, true);
  y += 12;
  y = block(amountInWords(d.total, d.currency), M, y, R - M, 8.5, true) + 1;
  if (d.currency !== "INR") {
    const inTax = taxed ? ` (taxable value ${formatMoney(toInr(d.taxable, d.fx_micro))}, GST ${formatMoney(toInr(d.cgst + d.sgst + d.igst, d.fx_micro))})` : "";
    y = block(`Value in rupees: ${formatMoney(d.total_inr)}${inTax}, at 1 ${d.currency} = ₹${formatRate(d.fx_micro)}`, M, y, R - M, 8, false, MUTED) + 1;
  }
  const wording = d.kind === "invoice" ? ENDORSEMENT[d.tax_mode] : undefined;
  if (wording) y = block(wording, M, y + 1, R - M, 8, true) + 1;

  // ── Tax by SAC ──
  if (taxed) {
    const intra = d.tax_mode === "intra";
    const head = ["SAC", "Taxable value", ...(intra ? ["CGST rate", "CGST", `${stateTax} rate`, stateTax] : ["IGST rate", "IGST"]), "Total tax"];
    const w = (R - M) / head.length;
    const put = (cells: string[], bold: boolean, color = INK) => {
      need(6);
      cells.forEach((c, i) => {
        if (i === 0) {
          font(7.5, bold, color);
          doc.text(c, M + 2, y + 3.6);
        } else right(c, M + w * (i + 1) - 2, y + 3.6, w - 3, 7.5, bold, color);
      });
      y += 5;
      rule(y);
    };
    y += 3;
    need(18);
    put(head, true, MUTED);
    for (const s of taxSummary(d.lines)) {
      const a = (n: number) => formatAmount(n, d.currency);
      put([s.sac, a(s.taxable), ...(intra ? [halfRate(s.gstBps), a(s.cgst), halfRate(s.gstBps), a(s.sgst)] : [formatPercent(s.gstBps), a(s.igst)]), a(s.cgst + s.sgst + s.igst)], false);
    }
    y += 3;
  }

  // ── Bank details and signature ──
  const b = d.kind === "quote" ? null : d.bank_snapshot;
  need(36);
  y += 3;
  const top = y;
  let bankEnd = top;
  if (b) {
    bankEnd = block("Bank details", M, bankEnd, 90, 8.5, true);
    const details: [string, string | null][] = [["Account name", b.account_name], ["Bank", [b.bank_name, b.branch].filter(Boolean).join(", ") || null], ["Account number", b.account_number], ["IFSC", b.ifsc], ["SWIFT", b.swift], ["UPI", b.upi]];
    for (const [k, v] of details) if (v) bankEnd = block(`${k}: ${v}`, M, bankEnd, W / 2 - M - 4, 8.5, false, INK);
  }
  right(`For ${co.legal_name}`, R, top + 8.5 * PT, R - mid, 8.5, true);
  let sign = top + 24;
  rule(sign - 1.5, R - 55, R);
  if (co.signatory) {
    right(co.signatory, R, sign + 8.5 * PT, R - mid);
    sign += lineH(8.5);
  }
  right("Authorised signatory", R, sign + 8 * PT, R - mid, 8, false, MUTED);
  y = Math.max(bankEnd, sign + 5) + 3;

  // ── Notes and terms ──
  for (const [head, body] of [["Notes", d.notes], ["Terms", d.terms]] as const) {
    if (!body) continue;
    need(12);
    y = block(head, M, y, R - M, 8.5, true);
    font(8, false, MUTED);
    for (const l of wrap(body, R - M)) {
      need(lineH(8));
      font(8, false, MUTED);
      doc.text(l, M, y + 8 * PT);
      y += lineH(8);
    }
    y += 3;
  }

  // ── Every page ──
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    if (d.status !== "issued") {
      doc.saveGraphicsState();
      doc.setGState(doc.GState({ opacity: 0.12 }));
      font(84, true, d.status === "draft" ? MUTED : RED);
      doc.text(d.status === "draft" ? "DRAFT" : "CANCELLED", W / 2, H / 2 + 20, { align: "center", angle: 45 });
      doc.restoreGraphicsState();
    }
    font(7.5, false, MUTED);
    doc.text(`${title} ${d.number ?? "(draft)"}`, M, H - 8);
    doc.text(`Page ${p} of ${n}`, R, H - 8, { align: "right" });
  }
  return doc;
}
