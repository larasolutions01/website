import Link from "next/link";
import type { ReactNode } from "react";
import { stateLabel, stateTaxName, ENDORSEMENT } from "@/lib/accounts/gst";
import { amountInWords, formatAmount, formatMoney, formatPercent, formatQty, formatRate } from "@/lib/accounts/money";
import { countryName } from "@/lib/accounts/pdf";
import { docHref, fmtDate, KINDS, STATUS_LABEL, statusOf, type Doc, type ShownStatus } from "@/lib/accounts/types";
import type { DocRow } from "@/lib/server/accounts/store";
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

const TONE: Record<ShownStatus, string> = {
  draft: "bg-section-tint text-body",
  issued: "bg-accent/10 text-[#1c4fd6]",
  overdue: "bg-danger/10 text-[#a8232a]",
  expired: "bg-[#fab219]/15 text-[#7a4d00]",
  cancelled: "bg-section-tint text-muted line-through",
};
export const StatusPill = ({ status }: { status: ShownStatus }) => <span className={cn("inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", TONE[status])}>{STATUS_LABEL[status]}</span>;

/** Documents, one per row. On a phone each row stacks, so nothing needs sideways scrolling. */
export function DocList({ rows, empty, showKind = false }: { rows: DocRow[]; empty: ReactNode; showKind?: boolean }) {
  if (!rows.length) return <p className="rounded-2xl border border-dashed border-line-strong bg-white p-8 text-center text-body">{empty}</p>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
      {rows.map((d) => (
        <li key={d.id}>
          <Link href={docHref(d)} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-3.5 hover:bg-section-tint sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_6rem] sm:items-center sm:px-5">
            <span className="truncate font-medium text-fg">{d.name}</span>
            <span className="text-right font-semibold tabular-nums text-fg sm:order-3">{formatMoney(d.total, d.currency)}</span>
            <span className="text-sm text-muted sm:order-2">
              {showKind && `${KINDS[d.kind].one} · `}
              {d.number ?? "No number yet"}
              <span className="block text-xs">{d.issue_date ? `${fmtDate(d.issue_date)} · ${KINDS[d.kind].due.toLowerCase()} ${fmtDate(d.due_date)}` : "Draft"}</span>
            </span>
            <span className="text-right sm:order-4">
              <StatusPill status={statusOf(d)} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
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
function Fact({ label, children }: { label: string; children: ReactNode }) {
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
        <Fact label={KINDS[d.kind].due}>{d.due_date ? fmtDate(d.due_date) : `${d.due_days} days after issue`}</Fact>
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
                {formatQty(l.qtyMilli)} × {formatAmount(l.unitPrice, d.currency)}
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
          <dt>Total</dt>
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
