"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { saveCreditNote } from "@/app/admin/accounts/actions";
import { stateTaxName, type CreditLeft } from "@/lib/accounts/gst";
import { creditFigures, type RawCredit } from "@/lib/accounts/input";
import { formatMoney, formatPercent, parseMoney, plainAmount } from "@/lib/accounts/money";
import type { Doc } from "@/lib/accounts/types";
import { Area, Input, Result, smallButton, useAccountsForm } from "./form";

type Invoice = Pick<Doc, "id" | "currency" | "fx_micro" | "place_of_supply" | "pay_igst" | "tax_mode" | "lines">;

/** A credit note against one invoice: an amount before GST for each of its lines. */
export function CreditForm({ id, version, invoice, left, start }: { id?: string; version?: number; invoice: Invoice; left: CreditLeft[]; start: RawCredit }) {
  const { state, pending, onSubmit, form } = useAccountsForm(saveCreditNote);
  const [raw, setRaw] = useState(start);
  const errors = state.errors;
  const gst = invoice.tax_mode !== "none";
  const money = (n: number) => formatMoney(n, invoice.currency);
  const set = (patch: Partial<RawCredit>) => setRaw((r) => ({ ...r, ...patch }));

  // The same tested module the server uses. The server works it out again on save and keeps its own answer.
  const typed = left.map((_, i) => (raw.parts[i]?.trim() ? parseMoney(raw.parts[i]!) : 0));
  const fits = typed.every((n, i) => n !== null && n <= left[i]!.taxable) && typed.some(Boolean);
  const figures = fits ? creditFigures(invoice, left, typed as number[]) : null;
  const rows: [string, string][] = figures
    ? [
        ...(gst ? ([["Before GST", money(figures.taxable)]] as [string, string][]) : []),
        ...(figures.cgst || figures.sgst ? ([["CGST", money(figures.cgst)], [stateTaxName(figures.place_of_supply), money(figures.sgst)]] as [string, string][]) : []),
        ...(figures.igst ? ([["IGST", money(figures.igst)]] as [string, string][]) : []),
      ]
    : [];

  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <input type="hidden" name="id" value={id ?? ""} />
      <input type="hidden" name="version" value={version ?? ""} />
      <input type="hidden" name="invoice" value={invoice.id} />
      <input type="hidden" name="credit" value={JSON.stringify(raw)} />

      <section className="grid gap-4 rounded-2xl border border-line bg-white p-5 sm:p-6 md:grid-cols-2">
        <Input id="reason" label="Reason" hint="Printed on the credit note" errors={errors} maxLength={300} value={raw.reason} onChange={(e) => set({ reason: e.target.value })} />
        <Area id="notes" label="Notes" hint="Printed on the credit note" optional errors={errors} rows={2} value={raw.notes} onChange={(e) => set({ notes: e.target.value })} />
      </section>

      <div className="mb-3 mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-semibold text-fg">How much to credit{gst && ", before GST"}</h2>
        <button type="button" onClick={() => set({ parts: left.map((l) => (l.taxable ? plainAmount(l.taxable) : "")) })} className={smallButton}>
          Credit everything left
        </button>
      </div>
      <ol className="space-y-3">
        {invoice.lines.map((l, i) => (
          <li key={i} className="grid gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-[minmax(0,1fr)_14rem] sm:p-5">
            <div className="min-w-0">
              <p className="whitespace-pre-line break-words text-sm text-fg">{l.description}</p>
              <p className="mt-1 text-xs text-muted">
                Invoiced {money(l.taxable)}
                {l.gstBps > 0 && ` + ${formatPercent(l.gstBps)} GST`} · {left[i]!.taxable ? `${money(left[i]!.taxable)} left to credit` : "all credited already"}
              </p>
            </div>
            {left[i]!.taxable > 0 && <Input id={`parts.${i}`} label={`Credit on line ${i + 1}`} errors={errors} inputMode="decimal" value={raw.parts[i] ?? ""} onChange={(e) => set({ parts: left.map((_, n) => (n === i ? e.target.value : (raw.parts[n] ?? ""))) })} />}
          </li>
        ))}
      </ol>
      {errors?.parts && <p role="alert" className="mt-3 text-sm text-danger">{errors.parts}</p>}

      <section aria-label="Totals" aria-live="polite" className="mt-6 max-w-lg rounded-2xl border border-line bg-white p-5 sm:p-6">
        {figures ? (
          <dl className="space-y-1.5 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-muted">{k}</dt>
                <dd className="tabular-nums text-fg">{v}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-t border-line pt-2 font-display text-lg font-semibold text-fg">
              <dt>Total credited</dt>
              <dd className="tabular-nums">{money(figures.total)}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-muted">The total appears once an amount is filled in.</p>
        )}
        <Button type="submit" disabled={pending} className="mt-5 w-full">
          {pending ? "Saving…" : "Save draft"}
        </Button>
        <p className="mt-2 text-xs text-muted">Saving doesn&apos;t issue or send anything. The invoice isn&apos;t reduced until you issue the credit note.</p>
        <Result state={state} />
      </section>
    </form>
  );
}
