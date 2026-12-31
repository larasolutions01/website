"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { saveBank, saveLogo, saveSettings } from "@/app/admin/accounts/actions";
import { STATES, stateLabel } from "@/lib/accounts/gst";
import { formatPercent } from "@/lib/accounts/money";
import type { Bank, Settings } from "@/lib/accounts/types";
import { Area, Choice, Input, Result, smallButton, useAccountsForm } from "./form";

const states = Object.keys(STATES).map((value) => ({ value, label: stateLabel(value) })).sort((a, b) => a.label.localeCompare(b.label, "en"));

export function SettingsForm({ settings: s }: { settings: Settings }) {
  const { state, pending, onSubmit, form } = useAccountsForm(saveSettings);
  // Keyed on the version, so after a save the form shows exactly what was stored.
  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <SettingsFields key={s.version} s={s} errors={state.errors} />
      <Button type="submit" disabled={pending} className="mt-5">
        {pending ? "Saving…" : "Save settings"}
      </Button>
      <Result state={state} />
    </form>
  );
}

function SettingsFields({ s, errors }: { s: Settings; errors?: Record<string, string> }) {
  const [registered, setRegistered] = useState(s.gst_registered === null ? "" : s.gst_registered ? "yes" : "no");
  const [services, setServices] = useState(() => s.services.map((x) => ({ name: x.name, sac: x.sac, gst: x.gstBps === null ? "" : formatPercent(x.gstBps).slice(0, -1) })));
  const setService = (i: number, patch: Partial<(typeof services)[number]>) => setServices((all) => all.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  return (
    <>
      <input type="hidden" name="version" value={s.version} />
      <input type="hidden" name="services" value={JSON.stringify(services)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input id="legal_name" label="Legal name" hint="Exactly as on your GST certificate" errors={errors} defaultValue={s.legal_name ?? ""} />
        <Input id="trade_name" label="Trade name" hint="Only if it's different" optional errors={errors} defaultValue={s.trade_name ?? ""} />
        <Area id="address" label="Registered address" errors={errors} defaultValue={s.address ?? ""} className="sm:col-span-2" />
        <Input id="city" label="City" optional errors={errors} defaultValue={s.city ?? ""} />
        <Input id="postal_code" label="PIN code" optional errors={errors} defaultValue={s.postal_code ?? ""} />
        <Choice id="state_code" label="State" errors={errors} options={states} placeholder="Not set" defaultValue={s.state_code ?? ""} />
        <Choice id="gst_registered" label="Registered for GST?" errors={errors} options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]} placeholder="Not set" value={registered} onChange={(e) => setRegistered(e.target.value)} />
        {registered === "yes" && <Input id="gstin" label="GSTIN" errors={errors} defaultValue={s.gstin ?? ""} autoCapitalize="characters" />}
        {registered === "yes" && <Input id="lut_number" label="LUT number" hint="Only needed for exports or SEZ without IGST" optional errors={errors} defaultValue={s.lut_number ?? ""} />}
        <Input id="pan" label="PAN" hint="Printed on documents if filled in" optional errors={errors} defaultValue={s.pan ?? ""} autoCapitalize="characters" />
        <Input id="signatory" label="Name under the signature" optional errors={errors} defaultValue={s.signatory ?? ""} />
        <Input id="email" label="Email on invoices" hint="Clients' replies go here" type="email" optional errors={errors} defaultValue={s.email ?? ""} />
        <Input id="phone" label="Phone on invoices" type="tel" optional errors={errors} defaultValue={s.phone ?? ""} />
        <Input id="website" label="Website" optional errors={errors} defaultValue={s.website ?? ""} />
        <Input id="invoice_prefix" label="Invoice number prefix" hint="Up to 3 characters. Leave empty for numbers like 20261231-001" optional errors={errors} maxLength={3} defaultValue={s.invoice_prefix} />
        <Input id="default_due_days" label="Usual payment terms (days)" optional errors={errors} inputMode="numeric" defaultValue={s.default_due_days ?? ""} />
        <Area id="default_terms" label="Usual terms on documents" optional errors={errors} defaultValue={s.default_terms ?? ""} className="sm:col-span-2" />
      </div>

      <h3 className="mt-7 font-display text-base font-semibold text-fg">Saved services</h3>
      <p className="mt-0.5 text-sm text-muted">Fills in the name, SAC code and GST rate when you add a line. Get the codes and rates from your CA.</p>
      <ul className="mt-3 space-y-3">
        {services.map((x, i) => (
          <li key={i} className="grid grid-cols-2 gap-3 rounded-xl border border-line p-3 sm:grid-cols-[minmax(0,1fr)_8rem_6rem_auto] sm:items-end">
            <Input id={`service-${i}-name`} label="Service" value={x.name} onChange={(e) => setService(i, { name: e.target.value })} className="col-span-2 sm:col-span-1" />
            <Input id={`service-${i}-sac`} label="SAC" inputMode="numeric" value={x.sac} onChange={(e) => setService(i, { sac: e.target.value })} />
            <Input id={`service-${i}-gst`} label="GST %" inputMode="decimal" value={x.gst} onChange={(e) => setService(i, { gst: e.target.value })} />
            <button type="button" onClick={() => setServices((all) => all.filter((_, n) => n !== i))} className={smallButton}>
              <Trash2 aria-hidden className="size-4" /> Remove<span className="sr-only"> service {i + 1}</span>
            </button>
          </li>
        ))}
      </ul>
      {errors?.services && <p role="alert" className="mt-2 text-sm text-danger">{errors.services}</p>}
      <div className="mt-3">
        <button type="button" onClick={() => setServices((all) => [...all, { name: "", sac: "", gst: "" }])} className={smallButton}>
          <Plus aria-hidden className="size-4" /> Add service
        </button>
      </div>
    </>
  );
}

/** Shrinks the picture in the browser, so PDFs stay small, and turns any image into a PNG. */
async function shrink(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 480 / img.naturalWidth, 240 / img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function LogoForm({ path }: { path: string | null }) {
  const { state, pending, send, form } = useAccountsForm(saveLogo);
  const [problem, setProblem] = useState("");
  return (
    <form
      ref={form}
      onSubmit={async (e) => {
        e.preventDefault();
        setProblem("");
        const file = new FormData(e.currentTarget).get("logo");
        if (!(file instanceof File) || !file.size) return setProblem("Choose an image first.");
        try {
          const small = await shrink(file);
          if (!small) throw new Error("empty");
          const f = new FormData();
          f.set("logo", small, "logo.png");
          send(f);
        } catch {
          setProblem("That file couldn't be read as an image. Try a PNG or JPG.");
        }
      }}
    >
      {path ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/admin/accounts/logo?p=${encodeURIComponent(path)}`} alt="Logo on documents" className="mb-4 max-h-24 max-w-full rounded-lg border border-line bg-white p-2" />
      ) : (
        <p className="mb-4 text-sm text-muted">Not set</p>
      )}
      <Input id="logo" label="Choose a logo" type="file" accept="image/png,image/jpeg,image/webp" hint="PDFs are white, so use a version with dark text" />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={smallButton}>
          {pending ? "Saving…" : "Save logo"}
        </button>
        {path && (
          <button
            type="button"
            disabled={pending}
            className={smallButton}
            onClick={() => {
              const f = new FormData();
              f.set("remove", "yes");
              send(f);
            }}
          >
            Remove logo
          </button>
        )}
      </div>
      {problem ? <p role="alert" className="mt-3 text-sm text-danger">{problem}</p> : <Result state={state} />}
    </form>
  );
}

export function BankForm({ bank: b }: { bank: Bank & { version: number } }) {
  const { state, pending, onSubmit, form } = useAccountsForm(saveBank);
  const errors = state.errors;
  return (
    <form ref={form} onSubmit={onSubmit} noValidate>
      <div key={b.version} className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="version" value={b.version} />
        <Input id="account_name" label="Name on the account" errors={errors} defaultValue={b.account_name ?? ""} />
        <Input id="bank_name" label="Bank" errors={errors} defaultValue={b.bank_name ?? ""} />
        <Input id="account_number" label="Account number" errors={errors} inputMode="numeric" defaultValue={b.account_number ?? ""} />
        <Input id="ifsc" label="IFSC" errors={errors} autoCapitalize="characters" defaultValue={b.ifsc ?? ""} />
        <Input id="branch" label="Branch" optional errors={errors} defaultValue={b.branch ?? ""} />
        <Input id="swift" label="SWIFT code" hint="For payments from abroad" optional errors={errors} autoCapitalize="characters" defaultValue={b.swift ?? ""} />
        <Input id="upi" label="UPI ID" optional errors={errors} defaultValue={b.upi ?? ""} />
        <Input id="password" label="Your password" type="password" autoComplete="current-password" hint="Asked again because this decides where clients pay" errors={errors} />
      </div>
      <Button type="submit" disabled={pending} className="mt-5">
        {pending ? "Checking…" : "Save bank details"}
      </Button>
      <Result state={state} />
    </form>
  );
}
