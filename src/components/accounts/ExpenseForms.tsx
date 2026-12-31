"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormStatusMessage } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { archiveVendor, cancelBill, payBill, reverseBillPayment, saveBill, saveVendor } from "@/app/admin/accounts/expenses/actions";
import { CATEGORIES, claimProblem, type RawBill, type RawBillPayment, type Vendor } from "@/lib/accounts/expenses";
import { STATES, stateLabel } from "@/lib/accounts/gst";
import { CURRENCIES, formatMoney, isCurrency, parseMoney, plainAmount, type Currency } from "@/lib/accounts/money";
import { METHODS } from "@/lib/accounts/types";
import type { VendorChoice } from "@/lib/server/accounts/store";
import { cn } from "@/lib/utils";
import { Area, Choice, Input, Result, smallButton, useAccountsForm, type Option } from "./form";

const options = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));
const states = Object.keys(STATES).map((value) => ({ value, label: stateLabel(value) })).sort((a, b) => a.label.localeCompare(b.label, "en"));
const currencies = Object.entries(CURRENCIES).map(([value, c]) => ({ value, label: `${value} – ${c.name}` }));
const worth = (typed: string) => (typed.trim() ? (parseMoney(typed) ?? 0) : 0);

// ── Vendors ────────────────────────────────────────────────────────────────

export function VendorForm({ vendor: v, countries, then }: { vendor?: Vendor; countries: Option[]; then?: "bill" }) {
  const { state, pending, onSubmit, form } = useAccountsForm(saveVendor);
  const [country, setCountry] = useState(v?.country ?? "IN");
  const errors = state.errors;
  const india = country === "IN";
  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <input type="hidden" name="id" value={v?.id ?? ""} />
      <input type="hidden" name="version" value={v?.version ?? ""} />
      <input type="hidden" name="then" value={then ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input id="name" label="Vendor name" hint="As printed on their bills" errors={errors} defaultValue={v?.name} className="sm:col-span-2" />
        <Choice id="country" label="Country" errors={errors} options={countries} value={country} onChange={(e) => setCountry(e.target.value)} />
        {india && <Choice id="state_code" label="State" optional errors={errors} options={states} placeholder="Not set" defaultValue={v?.state_code ?? ""} />}
        {india && <Input id="gstin" label="GSTIN" hint="Needed if you claim GST on their bills" optional errors={errors} defaultValue={v?.gstin ?? ""} autoCapitalize="characters" />}
        <Input id="contact_name" label="Contact person" optional errors={errors} defaultValue={v?.contact_name ?? ""} />
        <Input id="email" label="Email" type="email" optional errors={errors} defaultValue={v?.email ?? ""} />
        <Input id="phone" label="Phone" type="tel" optional errors={errors} defaultValue={v?.phone ?? ""} />
        <Area id="address" label="Address" optional errors={errors} rows={2} defaultValue={v?.address ?? ""} className="sm:col-span-2" />
        <Input id="city" label="City" optional errors={errors} defaultValue={v?.city ?? ""} />
        <Input id="postal_code" label={india ? "PIN code" : "Postal code"} optional errors={errors} defaultValue={v?.postal_code ?? ""} />
        <Area id="notes" label="Private notes" hint="Only staff see these" optional errors={errors} defaultValue={v?.notes ?? ""} className="sm:col-span-2" />
      </div>
      <Button type="submit" disabled={pending} className="mt-5">
        {pending ? "Saving…" : "Save vendor"}
      </Button>
      <Result state={state} />
    </form>
  );
}

export function ArchiveVendorForm({ vendor }: { vendor: Pick<Vendor, "id" | "archived"> }) {
  const { state, pending, onSubmit, form } = useAccountsForm(archiveVendor);
  return (
    <form ref={form} onSubmit={onSubmit} className="mt-4 border-t border-line pt-4">
      <input type="hidden" name="id" value={vendor.id} />
      <input type="hidden" name="archived" value={vendor.archived ? "no" : "yes"} />
      <button type="submit" disabled={pending} className={smallButton}>
        {vendor.archived ? "Restore vendor" : "Archive vendor"}
      </button>
      <p className="mt-2 text-xs text-muted">{vendor.archived ? "Puts them back in the list." : "Hides them from lists. Their bills stay."}</p>
      <Result state={state} />
    </form>
  );
}

// ── Expenses and bills ─────────────────────────────────────────────────────

/** `id` is made with the page, so pressing Save twice saves once. `version` is set when changing a saved one. */
export function BillForm({ id, version, start, vendors, registered, today }: { id: string; version?: number; start: RawBill; vendors: VendorChoice[]; registered: boolean; today: string }) {
  const { state, pending, onSubmit, form } = useAccountsForm(saveBill);
  const [once] = useState(id);
  const [raw, setRaw] = useState(start);
  const set = (patch: Partial<RawBill>) => setRaw((r) => ({ ...r, ...patch }));
  const errors = state.errors;
  const fresh = version === undefined;
  const currency: Currency = isCurrency(raw.currency) ? raw.currency : "INR";
  const inr = currency === "INR";
  const gst = inr ? worth(raw.cgst) + worth(raw.sgst) + worth(raw.igst) : 0;
  const total = worth(raw.amount) + gst;
  const vendor = vendors.find((v) => v.id === raw.vendor_id);
  const problem = raw.claim ? claimProblem({ registered, vendorGstin: vendor?.gstin ?? null, billNumber: raw.bill_number.trim() || null, gst }) : null;
  // GST boxes are hidden for other currencies, so nothing left in them may be sent.
  const sent: RawBill = inr ? { ...raw, total_inr: "" } : { ...raw, cgst: "", sgst: "", igst: "", claim: false };
  const claimError = errors?.claim ?? problem;

  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <input type="hidden" name="id" value={once} />
      <input type="hidden" name="version" value={version ?? ""} />
      <input type="hidden" name="bill" value={JSON.stringify(sent)} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <section className="grid gap-4 rounded-2xl border border-line bg-white p-5 sm:grid-cols-2 sm:p-6">
            <Input id="description" label="What it was for" errors={errors} maxLength={500} value={raw.description} onChange={(e) => set({ description: e.target.value })} className="sm:col-span-2" />
            <Choice id="category" label="Category" errors={errors} options={options(CATEGORIES)} placeholder="Choose a category" value={raw.category} onChange={(e) => set({ category: e.target.value })} />
            <div>
              <Choice id="vendor_id" label="Vendor" optional={fresh && raw.paid} errors={errors} options={vendors.map((v) => ({ value: v.id, label: v.name }))} placeholder="None" value={raw.vendor_id} onChange={(e) => set({ vendor_id: e.target.value })} />
              {fresh && <Link href="/admin/accounts/vendors/new?then=bill" className="mt-1.5 inline-block text-sm text-accent hover:underline">Add a new vendor first</Link>}
            </div>
            <Input id="bill_date" label="Bill date" type="date" max={today} errors={errors} value={raw.bill_date} onChange={(e) => set({ bill_date: e.target.value })} />
            <Input id="due_date" label="Due date" type="date" hint="Leave empty if it was due at once" optional errors={errors} min={raw.bill_date} value={raw.due_date} onChange={(e) => set({ due_date: e.target.value })} />
            <Input id="bill_number" label="Bill number" hint="The vendor's own number" optional errors={errors} maxLength={50} value={raw.bill_number} onChange={(e) => set({ bill_number: e.target.value })} />
            <Choice id="currency" label="Currency" errors={errors} options={currencies} value={raw.currency} onChange={(e) => set({ currency: e.target.value })} />
          </section>

          <section className="rounded-2xl border border-line bg-white p-5 sm:p-6">
            <h2 className="mb-4 font-display text-lg font-semibold text-fg">Amount</h2>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Input id="amount" label={inr ? "Before GST" : `Amount (${currency})`} errors={errors} inputMode="decimal" value={raw.amount} onChange={(e) => set({ amount: e.target.value })} className="col-span-2 sm:col-span-1" />
              {inr ? (
                <>
                  <Input id="cgst" label="CGST" optional errors={errors} inputMode="decimal" value={raw.cgst} onChange={(e) => set({ cgst: e.target.value })} />
                  <Input id="sgst" label="SGST" optional errors={errors} inputMode="decimal" value={raw.sgst} onChange={(e) => set({ sgst: e.target.value })} />
                  <Input id="igst" label="IGST" optional errors={errors} inputMode="decimal" value={raw.igst} onChange={(e) => set({ igst: e.target.value })} />
                </>
              ) : (
                <Input id="total_inr" label="Value in rupees" hint="From your bank statement, or your best rate if it isn't paid yet" errors={errors} inputMode="decimal" value={raw.total_inr} onChange={(e) => set({ total_inr: e.target.value })} className="col-span-2 lg:col-span-3" />
              )}
            </div>
            {inr && <p className="mt-3 text-sm text-muted">Copy the amounts of GST from the bill, in rupees. If the bill shows no GST, put the whole amount in the first box.</p>}
            <div className="mt-5 space-y-3 border-t border-line pt-4">
              {inr && registered && (
                <div>
                  <Tick id="claim" checked={raw.claim} onChange={(claim) => set({ claim })} bad={Boolean(claimError)}>GST can be claimed</Tick>
                  {claimError ? <p id="claim-error" role="alert" className="ml-7 mt-1 text-sm text-danger">{claimError}</p> : <p className="ml-7 mt-1 text-xs text-muted">Ask your CA which bills count. This doesn&apos;t check it for you.</p>}
                </div>
              )}
              <div>
                <Tick id="reverse_charge" checked={raw.reverse_charge} onChange={(reverse_charge) => set({ reverse_charge })}>Reverse charge may apply</Tick>
                <p className="ml-7 mt-1 text-xs text-muted">Such as software bought from abroad. It&apos;s listed for your CA; no tax is worked out here.</p>
              </div>
            </div>
          </section>
          <section className="rounded-2xl border border-line bg-white p-5 sm:p-6">
            <Area id="notes" label="Private note" optional errors={errors} rows={2} maxLength={1000} value={raw.notes} onChange={(e) => set({ notes: e.target.value })} />
          </section>
        </div>

        <section aria-label="Total and payment" className="rounded-2xl border border-line bg-white p-5 sm:p-6">
          <p className="text-sm text-muted">Total</p>
          <p aria-live="polite" className="break-words font-display text-2xl font-semibold tabular-nums text-fg">{formatMoney(total, currency)}</p>
          {fresh && (
            <div className="mt-5 border-t border-line pt-4">
              <Tick id="paid" checked={raw.paid} onChange={(paid) => set({ paid, ...(paid && !raw.paid_on ? { paid_on: raw.bill_date } : {}) })}>Already paid in full</Tick>
              {raw.paid ? (
                <div className="mt-4 space-y-4">
                  <Input id="paid_on" label="Paid on" type="date" max={today} errors={errors} value={raw.paid_on} onChange={(e) => set({ paid_on: e.target.value })} />
                  <Choice id="method" label="How" errors={errors} options={options(METHODS)} placeholder="Choose" value={raw.method} onChange={(e) => set({ method: e.target.value })} />
                  <Input id="reference" label="Reference" hint="Such as the UTR number" optional errors={errors} maxLength={100} value={raw.reference} onChange={(e) => set({ reference: e.target.value })} />
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted">Leave this off for a bill you still have to pay, or paid in part.</p>
              )}
            </div>
          )}
          <Button type="submit" disabled={pending} className="mt-5 w-full">
            {pending ? "Saving…" : "Save expense"}
          </Button>
          {fresh && <p className="mt-2 text-xs text-muted">You can add the receipt on the next page.</p>}
          <Result state={state} />
        </section>
      </div>
    </form>
  );
}

function Tick({ id, checked, onChange, bad, children }: { id: string; checked: boolean; onChange: (on: boolean) => void; bad?: boolean; children: string }) {
  return (
    <label className="flex min-h-8 items-center gap-3 text-sm font-medium text-fg">
      <input type="checkbox" id={id} checked={checked} onChange={(e) => onChange(e.target.checked)} aria-invalid={bad || undefined} aria-describedby={bad ? `${id}-error` : undefined} className="size-4 shrink-0 accent-electric" />
      {children}
    </label>
  );
}

export function PayBillForm({ id, bill, balance, currency, today }: { id: string; bill: string; balance: number; currency: Currency; today: string }) {
  const { state, pending, onSubmit, form } = useAccountsForm(payBill);
  const [once] = useState(id);
  const [raw, setRaw] = useState<RawBillPayment>({ paid_on: today, method: "", reference: "", notes: "", amount: plainAmount(balance), bank: "" });
  const set = (patch: Partial<RawBillPayment>) => setRaw((r) => ({ ...r, ...patch }));
  const errors = state.errors;
  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <input type="hidden" name="id" value={once} />
      <input type="hidden" name="bill" value={bill} />
      <input type="hidden" name="payment" value={JSON.stringify(raw)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input id="amount" label={`Amount paid (${currency})`} hint={`${formatMoney(balance, currency)} is left to pay`} errors={errors} inputMode="decimal" value={raw.amount} onChange={(e) => set({ amount: e.target.value })} />
        {currency !== "INR" && <Input id="bank" label="Rupees on your bank statement" errors={errors} inputMode="decimal" value={raw.bank} onChange={(e) => set({ bank: e.target.value })} />}
        <Input id="paid_on" label="Date" type="date" max={today} errors={errors} value={raw.paid_on} onChange={(e) => set({ paid_on: e.target.value })} />
        <Choice id="method" label="How" errors={errors} options={options(METHODS)} placeholder="Choose" value={raw.method} onChange={(e) => set({ method: e.target.value })} />
        <Input id="reference" label="Reference" hint="Such as the UTR number" optional errors={errors} maxLength={100} value={raw.reference} onChange={(e) => set({ reference: e.target.value })} />
      </div>
      <Button type="submit" disabled={pending} className="mt-5">
        {pending ? "Saving…" : "Record payment"}
      </Button>
      <p className="mt-2 text-xs text-muted">This only records a payment you have already made. It doesn&apos;t move any money.</p>
      <Result state={state} />
    </form>
  );
}

/** Reverse one payment, or cancel the whole expense. Both ask for a reason. */
export function UndoForm({ id, what }: { id: string; what: "payment" | "expense" }) {
  const payment = what === "payment";
  const { state, pending, onSubmit, form } = useAccountsForm(payment ? reverseBillPayment : cancelBill);
  const verb = payment ? "Reverse" : "Cancel";
  const field = `reason-${id}`;
  return (
    <details className={payment ? "mt-2" : "rounded-2xl border border-line bg-white p-5"}>
      <summary className={cn("cursor-pointer text-sm", payment ? "text-accent" : "font-semibold text-fg")}>
        {verb} this {what}
      </summary>
      <p className="mt-3 text-sm text-body">{payment ? "Use this if it was entered by mistake or bounced. The bill becomes due again." : "Use this if it was entered by mistake."} It stays on record, marked as {payment ? "reversed" : "cancelled"}.</p>
      <form
        ref={form}
        className="mt-4"
        onSubmit={(e) => {
          if (window.confirm(`${verb} this ${what}? This can't be undone.`)) onSubmit(e);
          else e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={id} />
        <Area id={field} name="reason" label="Reason" required maxLength={500} rows={2} />
        <button type="submit" disabled={pending} className={cn(smallButton, "mt-3 text-danger! hover:border-danger!")}>
          {pending ? "Saving…" : `${verb} ${what}`}
        </button>
        <Result state={state} />
      </form>
    </details>
  );
}

// ── Receipts ───────────────────────────────────────────────────────────────

/** A phone photo is often over 5 MB. This keeps it readable at a few hundred KB, and drops its location data. */
async function photoToJpeg(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff"; // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ReceiptForm({ bill, has }: { bill: string; has: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ error?: string; done?: string }>({});
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const file = new FormData(form).get("receipt");
    if (!(file instanceof File) || !file.size) return setResult({ error: "Choose a file first." });
    setBusy(true);
    setResult({});
    try {
      const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const body = pdf ? file : await photoToJpeg(file).catch(() => null);
      if (!body) return setResult({ error: "That photo couldn't be read. Try a PDF, JPG or PNG." });
      if (body.size > 5 * 1024 * 1024) return setResult({ error: "That file is over 5 MB. Try a smaller one." });
      const res = await fetch(`/admin/accounts/expenses/${bill}/receipt`, { method: "POST", body });
      const answer = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return setResult({ error: answer.error ?? (res.status === 401 ? "You've been signed out. Sign in again." : "That didn't save. Please try again.") });
      form.reset();
      setResult({ done: "Receipt saved." });
      router.refresh();
    } catch {
      setResult({ error: "That didn't send. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={onSubmit}>
      <Input id="receipt" label={has ? "Replace it" : "Add the receipt"} type="file" accept="application/pdf,image/*" hint="A PDF or photo, up to 5 MB" />
      <button type="submit" disabled={busy} className={cn(smallButton, "mt-3")}>
        {busy ? "Saving…" : "Save receipt"}
      </button>
      {(result.error || result.done) && (
        <div className="mt-3">
          <FormStatusMessage status={result.error ? "error" : "success"} message={result.error ?? result.done ?? ""} />
        </div>
      )}
    </form>
  );
}
