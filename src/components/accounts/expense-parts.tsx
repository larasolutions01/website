import Link from "next/link";
import type { ReactNode } from "react";
import { BILL_STATES, CATEGORIES, type Bill, type BillState } from "@/lib/accounts/expenses";
import { formatMoney } from "@/lib/accounts/money";
import { cellText, type Column, type Table } from "@/lib/accounts/reports";
import { fmtDate } from "@/lib/accounts/types";
import { cn } from "@/lib/utils";

const TONE: Record<BillState, string> = {
  unpaid: "bg-accent/10 text-[#1c4fd6]",
  part_paid: "bg-[#fab219]/15 text-[#7a4d00]",
  overdue: "bg-danger/10 text-[#a8232a]",
  paid: "bg-success/10 text-[#0b6b3a]",
  cancelled: "bg-section-tint text-muted line-through",
};
export const BillPill = ({ state }: { state: BillState }) => <span className={cn("inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", TONE[state])}>{BILL_STATES[state]}</span>;

export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-2xl border border-dashed border-line-strong bg-white p-8 text-center text-body">{children}</p>;

/** Expenses and bills, one per row. */
export function BillList({ rows, empty }: { rows: Bill[]; empty: ReactNode }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
      {rows.map((b) => (
        <li key={b.id}>
          <Link href={`/admin/accounts/expenses/${b.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-3.5 hover:bg-section-tint sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_6rem] sm:items-center sm:px-5">
            <span className="min-w-0">
              <span className="block truncate font-medium text-fg">{b.vendor ?? b.description}</span>
              {b.vendor && <span className="block truncate text-xs text-muted">{b.description}</span>}
            </span>
            <span className={cn("text-right font-semibold tabular-nums sm:order-3", b.state === "cancelled" ? "text-muted line-through" : "text-fg")}>
              {formatMoney(b.total, b.currency)}
              {b.balance > 0 && b.balance < b.total && <span className="block text-xs font-normal text-muted">{formatMoney(b.balance, b.currency)} left</span>}
            </span>
            <span className="text-sm text-muted sm:order-2">
              {CATEGORIES[b.category]}
              <span className="block text-xs">
                {fmtDate(b.bill_date)}
                {b.balance > 0 && ` · ${b.state === "overdue" ? "was due" : "due"} ${fmtDate(b.due_date)}`}
                {!b.receipt_path && b.state !== "cancelled" && " · no receipt"}
              </span>
            </span>
            <span className="text-right sm:order-4">
              <BillPill state={b.state} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** One table of a report. The CSV has the same rows, and more columns. On a phone the table scrolls sideways inside its own box. */
export function ReportTable({ table: t }: { table: Table }) {
  const cols = t.columns.map((c, i) => ({ ...c, i })).filter((c) => !c.csvOnly);
  const right = (c: Column) => ["money", "rate", "count"].includes(c.type ?? "");
  const cell = (c: Column) => cn("px-3 py-2.5 first:pl-5 last:pr-5", right(c) ? "whitespace-nowrap text-right tabular-nums" : c.type === "date" ? "whitespace-nowrap" : "min-w-28 break-words");
  return (
    <section className="mb-7">
      <h2 className="mb-1 font-display text-xl font-semibold text-fg">{t.title}</h2>
      {t.note && <p className="mb-2 text-sm text-muted">{t.note}</p>}
      {t.rows.length === 0 ? (
        <Empty>{t.empty ?? "Nothing in this period."}</Empty>
      ) : (
        // Focusable, so it can be scrolled from the keyboard too.
        <div tabIndex={0} role="region" aria-label={t.title} className="mt-2 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-section-tint text-left text-xs text-muted">
              <tr>{cols.map((c) => <th key={c.key} scope="col" className={cn(cell(c), "font-semibold")}>{c.label || <span className="sr-only">Line</span>}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {t.rows.map((r, n) => {
                // The link goes on the first column that isn't a date.
                const main = cols.find((c) => c.type !== "date" && cellText(r.cells[c.i], c))?.key;
                return (
                  <tr key={n}>
                    {cols.map((c) => (
                      <td key={c.key} className={cn(cell(c), "text-fg")}>
                        {r.href && c.key === main ? <Link href={r.href} className="text-accent hover:underline">{cellText(r.cells[c.i], c)}</Link> : cellText(r.cells[c.i], c)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
            {t.total && (
              <tfoot className="border-t border-line-strong font-semibold text-fg">
                <tr>{cols.map((c) => <td key={c.key} className={cell(c)}>{cellText(t.total![c.i], c)}</td>)}</tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}
