import Link from "next/link";
import type { ReactNode } from "react";
import { stateLabel, stateTaxName, ENDORSEMENT } from "@/lib/accounts/gst";
import { amountInWords, formatAmount, formatMoney, formatPercent, formatQty, formatRate } from "@/lib/accounts/money";
import { countryName } from "@/lib/accounts/pdf";
import { fyChoices, fyLabel, PARTS, type Period } from "@/lib/accounts/periods";
import { docHref, fmtDate, KINDS, METHODS, STATE_LABEL, type Doc, type State } from "@/lib/accounts/types";
import { CURRENCIES, type Currency } from "@/lib/accounts/money";
import type { DocRow, PaymentRow } from "@/lib/server/accounts/store";
import { cn } from "@/lib/utils";

export const pill = "inline-flex min-h-10 items-center gap-2 rounded-full border border-line-strong bg-white px-4 py-2 text-sm font-medium text-fg hover:border-accent";

export function PageHead({ title, children, back }: { title: ReactNode; children?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6">
      {back && (
        <Link href={back.href} className="text-sm text-accent hover:underline">
          ← {back.label}
        </Link>
      )}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="min-w-0 break-words font-display text-3xl font-semibold text-fg">{title}</h1>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </div>
  );
}

const TONE: Record<State, string> = {
  draft: "bg-section-tint text-body",
  issued: "bg-accent/10 text-[#1c4fd6]",
  part_paid: "bg-[#fab219]/15 text-[#7a4d00]",
  paid: "bg-success/10 text-[#0b6b3a]",
  credited: "bg-section-tint text-body",
  overdue: "bg-danger/10 text-[#a8232a]",
  expired: "bg-[#fab219]/15 text-[#7a4d00]",
  cancelled: "bg-section-tint text-muted line-through",
};
export const StatusPill = ({ status }: { status: State }) => <span className={cn("inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", TONE[status])}>{STATE_LABEL[status]}</span>;

/** Documents, one per row. `repeats` are drafts made by the recurring timer. On a phone each row stacks, so nothing needs sideways scrolling. */
export function DocList({ rows, empty, showKind = false, repeats }: { rows: DocRow[]; empty: ReactNode; showKind?: boolean; repeats?: Set<string> }) {
  if (!rows.length) return <p className="rounded-2xl border border-dashed border-line-strong bg-white p-8 text-center text-body">{empty}</p>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
      {rows.map((d) => (
        <li key={d.id}>
          <Link href={docHref(d)} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-3.5 hover:bg-section-tint sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_6rem] sm:items-center sm:px-5">
            <span className="truncate font-medium text-fg">{d.name}</span>
            <span className="text-right font-semibold tabular-nums text-fg sm:order-3">
              {formatMoney(d.total, d.currency)}
              {d.balance > 0 && d.balance < d.total && <span className="block text-xs font-normal text-muted">{formatMoney(d.balance, d.currency)} due</span>}
            </span>
            <span className="text-sm text-muted sm:order-2">
              {showKind && `${KINDS[d.kind].one} · `}
              {d.number ?? (repeats?.has(d.id) ? "From a recurring invoice" : "No number yet")}
              <span className="block text-xs">{d.issue_date ? `${fmtDate(d.issue_date)} · ${d.kind === "credit_note" ? `against ${d.against_number}` : `${KINDS[d.kind].due.toLowerCase()} ${fmtDate(d.due_date)}`}` : d.against_number ? `Against ${d.against_number}` : "Draft"}</span>
            </span>
            <span className="text-right sm:order-4">
              <StatusPill status={d.state} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Payments and refunds, one per row. */
export function PaymentList({ rows, empty }: { rows: PaymentRow[]; empty: ReactNode }) {
  if (!rows.length) return <p className="rounded-2xl border border-dashed border-line-strong bg-white p-8 text-center text-body">{empty}</p>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
      {rows.map((p) => {
        const gone = p.status === "reversed";
        return (
          <li key={p.id}>
            <Link href={`/admin/accounts/payments/${p.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-3.5 hover:bg-section-tint sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_minmax(0,1fr)] sm:items-center sm:px-5">
              <span className="truncate font-medium text-fg">{p.name}</span>
              <span className={cn("text-right font-semibold tabular-nums sm:order-3", gone ? "text-muted line-through" : "text-fg")}>
                {p.kind === "refund" && "−"}
                {formatMoney(p.amount, p.currency)}
              </span>
              <span className="col-span-2 text-sm text-muted sm:order-2 sm:col-span-1">
                {p.kind === "refund" ? "Refund · " : ""}
                {fmtDate(p.paid_on)} · {METHODS[p.method]}
                {p.reference && ` · ${p.reference}`}
                <span className="block text-xs">
                  {[gone && "Reversed", p.tds > 0 && `TDS ${formatMoney(p.tds)}`, p.invoices && `For ${p.invoices}`, p.unused > 0 && `${formatMoney(p.unused, p.currency)} unused credit`].filter(Boolean).join(" · ")}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export const select = "min-h-10 min-w-0 max-w-full rounded-full border border-line-strong bg-white px-3.5 text-sm text-fg";
/** Choose a financial year, and all of it, a quarter or a month. Works without JavaScript. */
export function PeriodPicker({ action, period, any = false, keep = {}, children }: { action: string; period: Period | null; any?: boolean; keep?: Record<string, string | undefined>; children?: ReactNode }) {
  return (
    <form action={action} className="mb-5 flex flex-wrap items-center gap-2">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <select key={`y${period?.fy}`} name="fy" aria-label="Financial year" defaultValue={period?.fy ?? ""} className={select}>
        {any && <option value="">Any time</option>}
        {fyChoices().map((fy) => (
          <option key={fy} value={fy}>
            FY {fyLabel(fy)}
          </option>
        ))}
      </select>
      <select key={`p${period?.part}`} name="part" aria-label="Part of the year" defaultValue={period?.part ?? "all"} className={select}>
        {PARTS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      {children}
      <button type="submit" className={pill}>Show</button>
    </form>
  );
}

/** Choose the client and currency a payment or refund is for, before the rest of the form. */
export function ClientPicker({ action, client, choices, currency, label }: { action: string; client: { id: string; name: string } | null; choices: { id: string; name: string }[]; currency: Currency | null; label: string }) {
  const all = !client || choices.some((c) => c.id === client.id) ? choices : [client, ...choices]; // archived since
  return (
    <form action={action} className="mb-5 flex flex-wrap items-center gap-2">
      <label htmlFor="client" className="w-full text-sm font-medium text-fg">{label}</label>
      <select key={client?.id} id="client" name="client" required defaultValue={client?.id ?? ""} className={cn(select, "flex-1 sm:max-w-sm")}>
        <option value="" disabled>Choose a client</option>
        {all.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {currency && (
        <select key={currency} name="currency" aria-label="Currency" defaultValue={currency} className={select}>
          {Object.keys(CURRENCIES).map((c) => <option key={c}>{c}</option>)}
        </select>
      )}
      <button type="submit" className={pill}>{client ? "Change" : "Continue"}</button>
    </form>
  );
}

export function Pager({ page, more, href }: { page: number; more: boolean; href: (page: number) => string }) {
  if (page === 1 && !more) return null;
  return (
    <nav aria-label="Pages" className="mt-4 flex justify-between">
      {page > 1 ? <Link href={href(page - 1)} className={pill}>Newer</Link> : <span />}
      {more && <Link href={href(page + 1)} className={pill}>Older</Link>}
    </nav>
  );
}

const lines = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join("\n");
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="whitespace-pre-line break-words text-sm text-fg">{children}</dd>
    </div>
  );
}

/** The document on screen, from the same figures the PDF uses. */
export function DocView({ doc: d }: { doc: Doc }) {
  const to = d.client_snapshot!;
  const co = d.company_snapshot!;
  const gst = d.tax_mode !== "none";
  const lut = d.tax_mode.endsWith("_lut");
  const taxed = gst && !lut;
  const credit = d.kind === "credit_note";
  const money = (n: number) => formatMoney(n, d.currency);
  const totals: [string, string][] = [
    ...(d.discount ? ([["Subtotal", money(d.gross)], ["Discount", `-${money(d.discount)}`]] as [string, string][]) : []),
    ...(gst ? ([["Taxable value", money(d.taxable)]] as [string, string][]) : []),
    ...(d.tax_mode === "intra" ? ([["CGST", money(d.cgst)], [stateTaxName(d.place_of_supply), money(d.sgst)]] as [string, string][]) : taxed ? ([["IGST", money(d.igst)]] as [string, string][]) : lut ? ([["IGST", "Nil (under LUT)"]] as [string, string][]) : []),
  ];
  return (
    <section aria-label="Document" className="rounded-2xl border border-line bg-white p-5 sm:p-6">
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Client">
          <span className="font-semibold">{to.name}</span>
          {"\n"}
          {lines(to.address, [to.city, to.postal_code].filter(Boolean).join(" "), to.country === "IN" ? to.state_code && stateLabel(to.state_code) : countryName(to.country), gst && to.gstin && `GSTIN ${to.gstin}`)}
        </Fact>
        <Fact label="From">
          <span className="font-semibold">{co.legal_name}</span>
          {"\n"}
          {lines(co.address, [co.city, co.postal_code].filter(Boolean).join(" "), co.state_code && stateLabel(co.state_code), gst && co.gstin && `GSTIN ${co.gstin}`)}
        </Fact>
        <Fact label="Date">{d.issue_date ? fmtDate(d.issue_date) : "Set on the day it's issued"}</Fact>
        {credit ? (
          <Fact label="Against invoice">
            <Link href={docHref({ kind: "invoice", id: d.against_id! })} className="text-accent hover:underline">{d.against_number}</Link> of {fmtDate(d.against_date)}
          </Fact>
        ) : (
          <Fact label={KINDS[d.kind].due}>{d.due_date ? fmtDate(d.due_date) : `${d.due_days} days after issue`}</Fact>
        )}
        {credit && <Fact label="Reason">{d.reason}</Fact>}
        {gst && <Fact label="Place of supply">{to.country === "IN" ? stateLabel(d.place_of_supply) : `Outside India (${countryName(to.country)})`}</Fact>}
        {d.reference && <Fact label="Reference">{d.reference}</Fact>}
        {d.currency !== "INR" && <Fact label="Exchange rate">{`1 ${d.currency} = ₹${formatRate(d.fx_micro)}`}</Fact>}
      </dl>

      <ol className="mt-6 divide-y divide-line border-y border-line">
        {d.lines.map((l, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-3 text-sm">
            <div className="min-w-0">
              <p className="whitespace-pre-line break-words text-fg">{l.description}</p>
              <p className="mt-0.5 text-xs text-muted">
                {credit ? "Credited" : `${formatQty(l.qtyMilli)} × ${formatAmount(l.unitPrice, d.currency)}`}
                {l.discountAmount > 0 && ` · less ${l.discount?.kind === "percent" ? `${formatPercent(l.discount.bps)}, ` : ""}${formatAmount(l.discountAmount, d.currency)}`}
                {gst && ` · SAC ${l.sac || "not set"}`}
                {taxed && ` · GST ${formatPercent(l.gstBps)}`}
              </p>
            </div>
            <p className="text-right font-medium tabular-nums text-fg">{formatAmount(l.taxable, d.currency)}</p>
          </li>
        ))}
      </ol>

      <dl className="ml-auto mt-4 max-w-sm space-y-1.5 text-sm">
        {totals.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="text-muted">{k}</dt>
            <dd className="tabular-nums text-fg">{v}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 border-t border-line pt-2 font-display text-lg font-semibold text-fg">
          <dt>{credit ? "Total credited" : "Total"}</dt>
          <dd className="tabular-nums">{money(d.total)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-right text-sm text-muted">{amountInWords(d.total, d.currency)}</p>
      {d.currency !== "INR" && <p className="mt-1 text-right text-sm text-muted">Value in rupees: {formatMoney(d.total_inr)}</p>}
      {d.kind === "invoice" && ENDORSEMENT[d.tax_mode] && <p className="mt-3 text-xs text-muted">{ENDORSEMENT[d.tax_mode]}</p>}
      {(d.notes || d.terms) && (
        <dl className="mt-5 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
          {d.notes && <Fact label="Notes">{d.notes}</Fact>}
          {d.terms && <Fact label="Terms">{d.terms}</Fact>}
        </dl>
      )}
    </section>
  );
}
