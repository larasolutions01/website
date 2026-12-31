"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { archiveClient, saveClient } from "@/app/admin/accounts/actions";
import { STATES, stateLabel } from "@/lib/accounts/gst";
import { CURRENCIES } from "@/lib/accounts/money";
import type { Client } from "@/lib/accounts/types";
import { Area, Choice, Input, Result, smallButton, useAccountsForm, type Option } from "./form";

const states = Object.keys(STATES).map((value) => ({ value, label: stateLabel(value) })).sort((a, b) => a.label.localeCompare(b.label, "en"));
const currencies = Object.entries(CURRENCIES).map(([value, c]) => ({ value, label: `${value} – ${c.name}` }));

export function ClientForm({ client: c, countries }: { client?: Client; countries: Option[] }) {
  const { state, pending, onSubmit, form } = useAccountsForm(saveClient);
  const [country, setCountry] = useState(c?.country ?? "IN");
  const errors = state.errors;
  const india = country === "IN";
  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <input type="hidden" name="id" value={c?.id ?? ""} />
      <input type="hidden" name="version" value={c?.version ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input id="name" label="Client name" hint="As it should appear on invoices" errors={errors} defaultValue={c?.name} className="sm:col-span-2" />
        <Input id="contact_name" label="Contact person" optional errors={errors} defaultValue={c?.contact_name ?? ""} />
        <Input id="email" label="Email" type="email" optional errors={errors} defaultValue={c?.email ?? ""} />
        <Input id="phone" label="Phone" type="tel" optional errors={errors} defaultValue={c?.phone ?? ""} />
        <Choice id="country" label="Country" errors={errors} options={countries} value={country} onChange={(e) => setCountry(e.target.value)} />
        <Area id="address" label="Billing address" hint="Needed before anything can be issued" errors={errors} defaultValue={c?.address ?? ""} className="sm:col-span-2" />
        <Input id="city" label="City" optional errors={errors} defaultValue={c?.city ?? ""} />
        <Input id="postal_code" label={india ? "PIN code" : "Postal code"} optional errors={errors} defaultValue={c?.postal_code ?? ""} />
        {india && <Choice id="state_code" label="State" errors={errors} options={states} placeholder="Choose a state" defaultValue={c?.state_code ?? ""} />}
        {india && <Input id="gstin" label="GSTIN" hint="Leave empty if they aren't registered" optional errors={errors} defaultValue={c?.gstin ?? ""} autoCapitalize="characters" />}
        <Choice id="currency" label="Usual currency" errors={errors} options={currencies} defaultValue={c?.currency ?? "INR"} />
        <Input id="due_days" label="Payment terms (days)" optional hint="Leave empty to use the one in Settings" errors={errors} inputMode="numeric" defaultValue={c?.due_days ?? ""} />
        {india && (
          <label className="flex items-start gap-3 text-sm text-body sm:col-span-2">
            <input type="checkbox" name="sez" defaultChecked={c?.sez} className="mt-0.5 size-4 accent-electric" />
            This client is an SEZ unit or developer
          </label>
        )}
        <Area id="notes" label="Private notes" hint="Only staff see these" optional errors={errors} defaultValue={c?.notes ?? ""} className="sm:col-span-2" />
      </div>
      <Button type="submit" disabled={pending} className="mt-5">
        {pending ? "Saving…" : "Save client"}
      </Button>
      <Result state={state} />
    </form>
  );
}

export function ArchiveForm({ client }: { client: Pick<Client, "id" | "archived"> }) {
  const { state, pending, onSubmit, form } = useAccountsForm(archiveClient);
  return (
    <form ref={form} onSubmit={onSubmit} className="mt-4 border-t border-line pt-4">
      <input type="hidden" name="id" value={client.id} />
      <input type="hidden" name="archived" value={client.archived ? "no" : "yes"} />
      <button type="submit" disabled={pending} className={smallButton}>
        {client.archived ? "Restore client" : "Archive client"}
      </button>
      <p className="mt-2 text-xs text-muted">{client.archived ? "Puts them back in the list." : "Hides them from lists. Their documents stay."}</p>
      <Result state={state} />
    </form>
  );
}
