"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { saveDocument } from "@/app/admin/accounts/actions";
import { saveRecurring } from "@/app/admin/accounts/recurring/actions";
import { blankLine } from "@/lib/accounts/drafts";
import { EVERY, scheduleDates, type Every, type RawSchedule } from "@/lib/accounts/expenses";
import { STATES, stateLabel, stateTaxName } from "@/lib/accounts/gst";
import { readDocument, type RawDocument, type RawLine } from "@/lib/accounts/input";
import { CURRENCIES, formatMoney } from "@/lib/accounts/money";
import { fmtDate, KINDS, type Client, type Kind, type Settings } from "@/lib/accounts/types";
import { Area, Choice, Input, Result, smallButton, useAccountsForm } from "./form";

type ClientChoice = Pick<Client, "id" | "name" | "country" | "sez" | "state_code" | "currency" | "due_days">;
const stateOptions = Object.keys(STATES).map((value) => ({ value, label: stateLabel(value) })).sort((a, b) => a.label.localeCompare(b.label, "en"));
const currencyOptions = Object.entries(CURRENCIES).map(([value, c]) => ({ value, label: `${value} – ${c.name}` }));

export function DocumentForm({ kind, id, version, clientId: startClient, start, clients, settings, schedule }: {
  kind: Kind;
  id?: string;
  version?: number;
  clientId: string;
  start: RawDocument;
  clients: ClientChoice[];
  settings: Pick<Settings, "gst_registered" | "state_code" | "services">;
  /** Set for a recurring invoice: when to make each draft. */
  schedule?: RawSchedule;
}) {
  const { state, pending, onSubmit, form } = useAccountsForm(schedule ? saveRecurring : saveDocument);
  const [raw, setRaw] = useState(start);
  const [clientId, setClientId] = useState(startClient);
  // Lines keep their own keys, so removing one doesn't move what was typed in the others.
  const [keys, setKeys] = useState(() => start.lines.map((_, i) => i));
  const client = clients.find((c) => c.id === clientId);
  const gst = settings.gst_registered === true;
  const errors = state.errors;

  const set = (patch: Partial<RawDocument>) => setRaw((r) => ({ ...r, ...patch }));
  const setLine = (i: number, patch: Partial<RawLine>) => setRaw((r) => ({ ...r, lines: r.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)) }));
  const addLine = (line: RawLine) => {
    setRaw((r) => {
      // Fill the untouched first line instead of leaving an empty one above.
      const only = r.lines.length === 1 && !r.lines[0]!.description && !r.lines[0]!.price;
      return { ...r, lines: only && line.description ? [line] : [...r.lines, line] };
    });
    setKeys((k) => [...k, Math.max(-1, ...k) + 1]);
  };
  const removeLine = (i: number) => {
    setRaw((r) => ({ ...r, lines: r.lines.filter((_, n) => n !== i) }));
    setKeys((k) => k.filter((_, n) => n !== i));
  };
  const chooseClient = (next: string) => {
    setClientId(next);
    const c = clients.find((x) => x.id === next);
    if (c) set({ currency: c.currency, place_of_supply: "", ...(c.due_days !== null ? { due_days: String(c.due_days) } : {}) });
  };

  // The same tested module the server uses. The server works it out again on save and keeps its own answer.
  const figures = useMemo(() => {
    if (!client) return null;
    const r = readDocument(raw, settings, client);
    return r.ok ? r.data : null;
  }, [raw, settings, client]);
  const money = (n: number) => formatMoney(n, figures!.currency);

  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id ?? ""} />
      <input type="hidden" name="version" value={version ?? ""} />
      <input type="hidden" name="doc" value={JSON.stringify(raw)} />

      {schedule && <ScheduleFields start={schedule} errors={errors} />}
      <section className="grid gap-4 rounded-2xl border border-line bg-white p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
        <Choice id="client_id" label="Client" errors={errors} options={clients.map((c) => ({ value: c.id, label: c.name }))} placeholder="Choose a client" value={clientId} onChange={(e) => chooseClient(e.target.value)} className="sm:col-span-2" />
        <Input id="due_days" label={KINDS[kind].days} errors={errors} inputMode="numeric" value={raw.due_days} onChange={(e) => set({ due_days: e.target.value })} />
        <Input id="reference" label="Reference" hint="Such as a purchase order number" optional errors={errors} value={raw.reference} onChange={(e) => set({ reference: e.target.value })} />
        <Choice id="currency" label="Currency" errors={errors} options={currencyOptions} value={raw.currency} onChange={(e) => set({ currency: e.target.value })} />
        {raw.currency !== "INR" && <Input id="fx" label={`Rupees per ${raw.currency}`} hint="Enter the rate you want on record" errors={errors} inputMode="decimal" value={raw.fx} onChange={(e) => set({ fx: e.target.value })} />}
        {gst && client?.country === "IN" && (
          <Choice id="place_of_supply" label="Place of supply" hint="Decides CGST + SGST or IGST" errors={errors} options={stateOptions} placeholder={`Client's state: ${stateLabel(client.state_code)}`} value={raw.place_of_supply} onChange={(e) => set({ place_of_supply: e.target.value })} className="sm:col-span-2" />
        )}
        {gst && client && (client.country !== "IN" || client.sez) && (
          <Choice id="pay_igst" label={client.sez ? "SEZ supply" : "Export"} hint="Ask your CA if you're not sure" options={[{ value: "no", label: "Under LUT, no IGST" }, { value: "yes", label: "Charge IGST" }]} value={raw.pay_igst ? "yes" : "no"} onChange={(e) => set({ pay_igst: e.target.value === "yes" })} />
        )}
      </section>

      <h2 className="mb-3 mt-8 font-display text-xl font-semibold text-fg">Lines</h2>
      <ol className="space-y-3">
        {raw.lines.map((l, i) => {
          const at = (k: string) => `lines.${i}.${k}`;
          return (
            <li key={keys[i]} className="rounded-2xl border border-line bg-white p-4 sm:p-5">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-12">
                <Area id={at("description")} label={`${i + 1}. Description`} errors={errors} rows={2} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} className="col-span-2 md:col-span-12" />
                <Input id={at("qty")} label="Quantity" errors={errors} inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} className="md:col-span-2" />
                <Input id={at("price")} label="Rate" errors={errors} inputMode="decimal" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} className="md:col-span-3" />
                <Input id={at("discount")} label="Discount" optional errors={errors} inputMode="decimal" value={l.discount} onChange={(e) => setLine(i, { discount: e.target.value })} className="md:col-span-2" />
                <Choice id={at("discountKind")} label="Discount in" options={[{ value: "percent", label: "%" }, { value: "amount", label: raw.currency }]} value={l.discountKind} onChange={(e) => setLine(i, { discountKind: e.target.value })} className={gst ? "md:col-span-1" : "md:col-span-2"} />
                {gst && <Input id={at("sac")} label="SAC" errors={errors} inputMode="numeric" value={l.sac} onChange={(e) => setLine(i, { sac: e.target.value })} className="md:col-span-2" />}
                {gst && <Input id={at("gst")} label="GST %" errors={errors} inputMode="decimal" value={l.gst} onChange={(e) => setLine(i, { gst: e.target.value })} className="md:col-span-2" />}
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <button type="button" onClick={() => removeLine(i)} disabled={raw.lines.length === 1} className={smallButton}>
                  <Trash2 aria-hidden className="size-4" /> Remove<span className="sr-only"> line {i + 1}</span>
                </button>
                {figures?.lines[i] && <p className="text-sm tabular-nums text-muted">{money(figures.lines[i]!.taxable)}</p>}
              </div>
            </li>
          );
        })}
      </ol>
      {errors?.lines && <p role="alert" className="mt-3 text-sm text-danger">{errors.lines}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => addLine(blankLine())} className={smallButton}>
          <Plus aria-hidden className="size-4" /> Add line
        </button>
        {settings.services.length > 0 && (
          <select aria-label="Add a saved service" value="" onChange={(e) => addLine(blankLine(settings.services[Number(e.target.value)]))} className="min-h-10 max-w-full rounded-lg border border-line-strong bg-white px-3 text-sm text-fg">
            <option value="" disabled>
              Add a saved service…
            </option>
            {settings.services.map((s, i) => (
              <option key={i} value={i}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="grid content-start gap-4 rounded-2xl border border-line bg-white p-5 sm:p-6">
          <Area id="notes" label="Notes" hint="Printed on the PDF" optional errors={errors} value={raw.notes} onChange={(e) => set({ notes: e.target.value })} />
          <Area id="terms" label="Terms" hint="Printed on the PDF" optional errors={errors} rows={4} value={raw.terms} onChange={(e) => set({ terms: e.target.value })} />
        </section>
        <section aria-label="Totals" aria-live="polite" className="content-start rounded-2xl border border-line bg-white p-5 sm:p-6">
          {figures ? (
            <dl className="space-y-1.5 text-sm">
              {figures.discount > 0 && <Row k="Subtotal" v={money(figures.gross)} />}
              {figures.discount > 0 && <Row k="Discount" v={`-${money(figures.discount)}`} />}
              {gst && <Row k="Taxable value" v={money(figures.taxable)} />}
              {figures.tax_mode === "intra" && <Row k="CGST" v={money(figures.cgst)} />}
              {figures.tax_mode === "intra" && <Row k={stateTaxName(figures.place_of_supply)} v={money(figures.sgst)} />}
              {["inter", "export_igst", "sez_igst"].includes(figures.tax_mode) && <Row k="IGST" v={money(figures.igst)} />}
              {figures.tax_mode.endsWith("_lut") && <Row k="IGST" v="Nil (under LUT)" />}
              <div className="flex justify-between gap-4 border-t border-line pt-2 font-display text-lg font-semibold text-fg">
                <dt>Total</dt>
                <dd className="tabular-nums">{money(figures.total)}</dd>
              </div>
              {figures.currency !== "INR" && <Row k="In rupees" v={formatMoney(figures.total_inr)} />}
            </dl>
          ) : (
            <p className="text-sm text-muted">Totals appear once the client and lines are filled in.</p>
          )}
          <Button type="submit" disabled={pending} className="mt-5 w-full">
            {pending ? "Saving…" : schedule ? "Save recurring invoice" : "Save draft"}
          </Button>
          <p className="mt-2 text-xs text-muted">{schedule ? "Each one is made as a draft. A person checks, issues and sends it." : "Saving doesn't issue or send anything. You'll see it before it gets a number."}</p>
          <Result state={state} />
        </section>
      </div>
      {clients.length === 0 && (
        <p className="mt-4 text-sm text-body">
          No clients yet. <Link href="/admin/accounts/clients/new" className="text-accent hover:underline">Add one first</Link>.
        </p>
      )}
    </form>
  );
}

function ScheduleFields({ start, errors }: { start: RawSchedule; errors?: Record<string, string> }) {
  const [raw, setRaw] = useState(start);
  const set = (patch: Partial<RawSchedule>) => setRaw((r) => ({ ...r, ...patch }));
  const dates = /^\d{4}-\d\d-\d\d$/.test(raw.start_on) && Object.hasOwn(EVERY, raw.every) ? scheduleDates({ every: raw.every as Every, start_on: raw.start_on, end_on: raw.end_on || null }, 4) : [];
  return (
    <section aria-label="When" className="mb-6 rounded-2xl border border-line bg-white p-5 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Choice id="every" label="How often" errors={errors} options={Object.entries(EVERY).map(([value, label]) => ({ value, label }))} placeholder="Choose" value={raw.every} onChange={(e) => set({ every: e.target.value })} />
        <Input id="start_on" label="First one on" type="date" errors={errors} value={raw.start_on} onChange={(e) => set({ start_on: e.target.value })} />
        <Input id="end_on" label="Last one by" type="date" hint="Leave empty to keep going" optional errors={errors} min={raw.start_on} value={raw.end_on} onChange={(e) => set({ end_on: e.target.value })} />
      </div>
      {dates.length > 0 && <p className="mt-4 text-sm text-muted">Drafts on {dates.slice(0, 3).map(fmtDate).join(", ")}{dates.length > 3 ? ", and so on." : "."}</p>}
    </section>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-muted">{k}</dt>
    <dd className="tabular-nums text-fg">{v}</dd>
  </div>
);
