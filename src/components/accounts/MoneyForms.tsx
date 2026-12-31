"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { applyCredit, removeCredit, reversePayment, savePayment, saveRefund } from "@/app/admin/accounts/actions";
import type { RawPayment } from "@/lib/accounts/input";
import { formatMoney, parseMoney, plainAmount, type Currency } from "@/lib/accounts/money";
import { fmtDate, METHODS } from "@/lib/accounts/types";
import type { DocRow } from "@/lib/server/accounts/store";
import { cn } from "@/lib/utils";
import { Area, Choice, Input, Result, smallButton, useAccountsForm } from "./form";

const methods = Object.entries(METHODS).map(([value, label]) => ({ value, label }));
type Open = Pick<DocRow, "id" | "number" | "issue_date" | "due_date" | "balance" | "state">;
interface Props {
  /** Made with the page, so pressing Save twice saves once. */
  id: string;
  client: string;
  currency: Currency;
  today: string;
}
type Typed = Omit<RawPayment, "lines">;
const blank = (today: string): Typed => ({ paid_on: today, method: "bank_transfer", reference: "", notes: "", amount: "", bank: "", charge: "" });
/** What a box is worth while it's being typed. Nonsense counts as nothing here; the server marks it on save. */
const worth = (typed: string | undefined) => (typed?.trim() ? (parseMoney(typed) ?? 0) : 0);

function Hidden({ id, client, currency, payment }: Omit<Props, "today"> & { payment: RawPayment }) {
  return (
    <>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="client_id" value={client} />
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="payment" value={JSON.stringify(payment)} />
    </>
  );
}

/** The boxes a payment and a refund share. */
function Basics({ raw, set, errors, currency, today, amount, amountLabel, amountHint }: { raw: Typed; set: (patch: Partial<Typed>) => void; errors?: Record<string, string>; currency: Currency; today: string; amount: string; amountLabel: string; amountHint?: string }) {
  return (
    <section className="grid gap-4 rounded-2xl border border-line bg-white p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
      <Input id="paid_on" label="Date" type="date" max={today} errors={errors} value={raw.paid_on} onChange={(e) => set({ paid_on: e.target.value })} />
      <Choice id="method" label="How" errors={errors} options={methods} value={raw.method} onChange={(e) => set({ method: e.target.value })} />
      <Input id="reference" label="Reference" hint="Such as the UTR or cheque number" optional errors={errors} maxLength={100} value={raw.reference} onChange={(e) => set({ reference: e.target.value })} />
      <Input id="amount" label={`${amountLabel} (${currency})`} hint={amountHint} errors={errors} inputMode="decimal" value={amount} onChange={(e) => set({ amount: e.target.value })} />
      {currency !== "INR" && (
        <>
          <Input id="bank" label="Rupees on your bank statement" errors={errors} inputMode="decimal" value={raw.bank} onChange={(e) => set({ bank: e.target.value })} className="sm:col-span-2" />
          <Input id="charge" label="Bank charge in rupees" hint="If the bank kept some" optional errors={errors} inputMode="decimal" value={raw.charge} onChange={(e) => set({ charge: e.target.value })} className="sm:col-span-2" />
        </>
      )}
      <Area id="notes" label="Private note" optional errors={errors} rows={2} maxLength={1000} value={raw.notes} onChange={(e) => set({ notes: e.target.value })} className="sm:col-span-2 lg:col-span-4" />
    </section>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-muted">{k}</dt>
    <dd className="tabular-nums text-fg">{v}</dd>
  </div>
);

export function PaymentForm({ id, client, currency, today, open, start }: Props & { open: Open[]; start?: string }) {
  const { state, pending, onSubmit, form } = useAccountsForm(savePayment);
  const [once] = useState(id);
  const [raw, setRaw] = useState(() => blank(today));
  const [ownAmount, setOwnAmount] = useState(false); // until the total is typed, it follows the invoices
  const [split, setSplit] = useState<Record<string, { amount: string; tds: string }>>(() => {
    const first = open.find((i) => i.id === start);
    return first ? { [first.id]: { amount: plainAmount(first.balance), tds: "" } } : {};
  });
  const errors = state.errors;
  const inr = currency === "INR";
  const at = (i: string) => split[i] ?? { amount: "", tds: "" };
  const put = (i: string, patch: Partial<{ amount: string; tds: string }>) => setSplit((s) => ({ ...s, [i]: { ...(s[i] ?? { amount: "", tds: "" }), ...patch } }));

  const toInvoices = open.reduce((n, i) => n + worth(at(i.id).amount), 0);
  const tds = open.reduce((n, i) => n + worth(at(i.id).tds), 0);
  const amount = ownAmount ? raw.amount : toInvoices || tds ? plainAmount(toInvoices) : "";
  const extra = worth(amount) - toInvoices;
  const money = (n: number) => formatMoney(n, currency);
  const payment: RawPayment = { ...raw, amount, lines: open.map((i) => ({ invoice: i.id, ...at(i.id) })) };

  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <Hidden id={once} client={client} currency={currency} payment={payment} />
      <Basics
        raw={raw} errors={errors} currency={currency} today={today} amount={amount} amountLabel="Amount received" amountHint={inr ? "Without TDS" : undefined}
        set={(patch) => {
          if (patch.amount !== undefined) setOwnAmount(patch.amount !== "");
          setRaw((r) => ({ ...r, ...patch }));
        }}
      />

      <h2 className="mb-1 mt-8 font-display text-xl font-semibold text-fg">Which invoices is it for?</h2>
      {open.length === 0 ? (
        <p className="text-sm text-body">This client has no unpaid invoices in {currency}. The whole amount will be kept as their credit.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">Leave an invoice empty if this payment isn&apos;t for it.{inr && " If the client deducted TDS, enter the exact amount they deducted."}</p>
          <ol className="space-y-3">
            {open.map((i) => {
              const v = at(i.id);
              const after = i.balance - worth(v.amount) - worth(v.tds);
              return (
                <li key={i.id} className="rounded-2xl border border-line bg-white p-4 sm:p-5">
                  <div className="grid grid-cols-2 items-start gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="col-span-2 md:col-span-1">
                      <p className="font-semibold text-fg">{i.number}</p>
                      <p className="text-xs text-muted">
                        {fmtDate(i.issue_date)} · {i.state === "overdue" ? "was due" : "due"} {fmtDate(i.due_date)}
                      </p>
                      <p className="mt-1 text-sm tabular-nums text-body">{money(i.balance)} due</p>
                    </div>
                    <Input id={`${i.id}.amount`} label="Received" errors={errors} inputMode="decimal" value={v.amount} onChange={(e) => put(i.id, { amount: e.target.value })} className={inr ? undefined : "col-span-2 md:col-span-1"} />
                    {inr && <Input id={`${i.id}.tds`} label="TDS deducted" errors={errors} inputMode="decimal" value={v.tds} onChange={(e) => put(i.id, { tds: e.target.value })} />}
                    <div className="col-span-2 flex items-center justify-between gap-3 md:col-span-1 md:block md:text-right">
                      <p className={cn("text-sm tabular-nums", after < 0 ? "text-danger" : "text-muted")}>{after < 0 ? `${money(-after)} too much` : after === 0 ? "Fully paid" : `${money(after)} left`}</p>
                      <button type="button" onClick={() => put(i.id, { amount: plainAmount(Math.max(0, i.balance - worth(v.tds))) })} className={cn(smallButton, "md:mt-2")}>
                        Fill in full<span className="sr-only"> for {i.number}</span>
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          {errors?.lines && <p role="alert" className="mt-3 text-sm text-danger">{errors.lines}</p>}
        </>
      )}

      <section aria-label="Summary" aria-live="polite" className="mt-6 max-w-lg rounded-2xl border border-line bg-white p-5 sm:p-6">
        <dl className="space-y-1.5 text-sm">
          <Row k="Money received" v={money(worth(amount))} />
          <Row k="For the invoices above" v={money(toInvoices)} />
          {inr && <Row k="TDS deducted" v={money(tds)} />}
          {extra > 0 && <Row k="Left over" v={money(extra)} />}
        </dl>
        {extra > 0 && <p className="mt-3 text-sm text-body">The {money(extra)} left over will be kept as this client&apos;s credit, to use on a later invoice or refund. If it&apos;s an advance for work not yet billed, GST can be due now: ask your CA.</p>}
        {extra < 0 && <p className="mt-3 text-sm text-danger">The invoices add up to more than the money received.</p>}
        <Button type="submit" disabled={pending} className="mt-5 w-full">
          {pending ? "Saving…" : "Save payment"}
        </Button>
        <p className="mt-2 text-xs text-muted">A saved payment can&apos;t be edited. If it&apos;s wrong, reverse it and enter it again.</p>
        <Result state={state} />
      </section>
    </form>
  );
}

export function RefundForm({ id, client, currency, today, credit }: Props & { credit: number }) {
  const { state, pending, onSubmit, form } = useAccountsForm(saveRefund);
  const [once] = useState(id);
  const [raw, setRaw] = useState(() => blank(today));
  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <Hidden id={once} client={client} currency={currency} payment={{ ...raw, lines: [] }} />
      <Basics raw={raw} set={(patch) => setRaw((r) => ({ ...r, ...patch }))} errors={state.errors} currency={currency} today={today} amount={raw.amount} amountLabel="Amount refunded" amountHint={`Up to ${formatMoney(credit, currency)}`} />
      <Button type="submit" disabled={pending} className="mt-5">
        {pending ? "Saving…" : "Save refund"}
      </Button>
      <p className="mt-2 text-xs text-muted">This only records a refund you have already paid. It doesn&apos;t move any money.</p>
      <Result state={state} />
    </form>
  );
}

export function ReverseForm({ id, noun }: { id: string; noun: "payment" | "refund" }) {
  const { state, pending, onSubmit, form } = useAccountsForm(reversePayment);
  return (
    <details className="rounded-2xl border border-line bg-white p-5">
      <summary className="cursor-pointer text-sm font-semibold text-fg">Reverse this {noun}</summary>
      <p className="mt-3 text-sm text-body">
        {noun === "payment" ? "Use this if it was entered by mistake or a cheque bounced. The invoices it paid become due again." : "Use this if it was entered by mistake. The money goes back to the client's credit."} The {noun} stays on record, marked as reversed.
      </p>
      <form
        ref={form}
        className="mt-4"
        onSubmit={(e) => {
          if (window.confirm(`Reverse this ${noun}? This can't be undone.`)) onSubmit(e);
          else e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={id} />
        <Area id="reason" label="Reason" required maxLength={500} rows={2} />
        <button type="submit" disabled={pending} className={cn(smallButton, "mt-3 text-danger! hover:border-danger!")}>
          {pending ? "Reversing…" : `Reverse ${noun}`}
        </button>
        <Result state={state} />
      </form>
    </details>
  );
}

/** Put a client's unused credit on an invoice. */
export function UseCreditForm({ invoice, currency, credit, balance }: { invoice: string; currency: Currency; credit: number; balance: number }) {
  const { state, pending, onSubmit, form } = useAccountsForm(applyCredit);
  return (
    <form ref={form} onSubmit={onSubmit} noValidate className="rounded-xl border border-line bg-section-tint p-4">
      <input type="hidden" name="id" value={invoice} />
      <p className="mb-3 text-sm text-fg">This client has {formatMoney(credit, currency)} of unused credit.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Input id="amount" name="amount" label="Use on this invoice" errors={state.errors} inputMode="decimal" defaultValue={plainAmount(Math.min(credit, balance))} className="min-w-0 flex-1" />
        <button type="submit" disabled={pending} className={cn(smallButton, "min-h-11!")}>
          {pending ? "Using…" : "Use credit"}
        </button>
      </div>
      <Result state={state} />
    </form>
  );
}

export function RemoveCreditForm({ id }: { id: string }) {
  const { state, pending, onSubmit, form } = useAccountsForm(removeCredit);
  return (
    <form
      ref={form}
      onSubmit={(e) => {
        if (window.confirm("Take this credit off the invoice? It goes back to the client's unused credit.")) onSubmit(e);
        else e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="min-h-10 text-sm font-medium text-accent hover:underline">
        Take off
      </button>
      {state.error && <Result state={state} />}
    </form>
  );
}
