/** Turning saved documents back into forms, previews and a first draft of an email. */
import type { RawDocument, RawLine } from "./input";
import { formatMoney, formatPercent, formatQty, formatRate, plainAmount } from "./money";
import { fmtDate, KINDS, type Bank, type Client, type Company, type Doc, type Party, type Service, type Settings } from "./types";

const percent = (bps: number) => formatPercent(bps).slice(0, -1);
export const blankLine = (s?: Service): RawLine => ({ description: s?.name ?? "", sac: s?.sac ?? "", qty: "1", price: "", discountKind: "percent", discount: "", gst: s?.gstBps != null ? percent(s.gstBps) : "" });

/** An empty form. Days and terms come from Settings if set there; otherwise they stay empty. */
export const blankDocument = (settings: Pick<Settings, "default_due_days" | "default_terms">): RawDocument => ({
  currency: "INR", fx: "", place_of_supply: "", pay_igst: false, due_days: settings.default_due_days === null ? "" : String(settings.default_due_days ?? ""), reference: "", notes: "", terms: settings.default_terms ?? "", lines: [blankLine()],
});

export const toRaw = (d: Doc, clientState: string | null): RawDocument => ({
  currency: d.currency, fx: d.currency === "INR" ? "" : formatRate(d.fx_micro), place_of_supply: d.place_of_supply === clientState ? "" : (d.place_of_supply ?? ""), pay_igst: d.pay_igst, due_days: String(d.due_days),
  reference: d.reference ?? "", notes: d.notes ?? "", terms: d.terms ?? "",
  lines: d.lines.map((l) => ({
    description: l.description, sac: l.sac, qty: formatQty(l.qtyMilli), price: plainAmount(l.unitPrice), discountKind: l.discount?.kind ?? "percent",
    discount: !l.discount ? "" : l.discount.kind === "percent" ? percent(l.discount.bps) : plainAmount(l.discount.value), gst: percent(l.gstBps),
  })),
});

/** A draft as it would look if issued now, for the page and the preview PDF. */
export function previewOf(d: Doc, client: Client, s: Settings, b: Bank): Doc {
  const party: Party = { name: client.name, contact_name: client.contact_name, email: client.email, phone: client.phone, address: client.address, city: client.city, state_code: client.state_code, postal_code: client.postal_code, country: client.country, gstin: client.gstin, sez: client.sez };
  const company: Company = { legal_name: s.legal_name ?? "Company name not set", trade_name: s.trade_name, address: s.address, city: s.city, state_code: s.state_code, postal_code: s.postal_code, email: s.email, phone: s.phone, website: s.website, gst_registered: s.gst_registered, gstin: s.gstin, pan: s.pan, lut_number: s.lut_number, signatory: s.signatory, logo_path: s.logo_path };
  return { ...d, client_snapshot: party, company_snapshot: company, bank_snapshot: b.account_number || b.upi ? b : null };
}

/** A starting point for the person to edit. Nothing is sent from here. */
export function emailDraft(d: Doc) {
  const noun = KINDS[d.kind].one.toLowerCase();
  const from = d.company_snapshot?.legal_name ?? "";
  const hello = d.client_snapshot?.contact_name ?? d.client_snapshot?.name ?? "";
  const due = d.kind === "invoice" ? `It is due on ${fmtDate(d.due_date)}.` : `It is valid until ${fmtDate(d.due_date)}.`;
  return {
    subject: `${KINDS[d.kind].one} ${d.number} from ${from}`,
    body: `Hello ${hello},\n\nPlease find attached ${noun} ${d.number} for ${formatMoney(d.total, d.currency)}. ${due}\n\nThank you,\n${from}`,
  };
}
