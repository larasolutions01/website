"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { qsrConsultSchema, qsrStageOptions, type QsrConsultInput } from "@/lib/validation";
import { useFormSubmit } from "@/components/forms/useFormSubmit";
import { ConsentCheckbox, Field, FormStatusMessage, Honeypot, Spinner, TextArea, TextInput } from "@/components/forms/fields";
import { Turnstile } from "@/components/forms/Turnstile";
import { CATEGORIES, STAGES } from "@/lib/qsr-compass/options";
import type { Analysis } from "@/lib/qsr-compass/types";

const STAGE_MAP: Record<Analysis["profile"]["stage"], (typeof qsrStageOptions)[number]> = {
  first: "Planning my first outlet",
  another: "Opening another outlet",
  relocation: "Relocating an outlet",
  growth: "Growing an existing outlet",
};

/**
 * Optional consultation request. Pre-fills only generic profile fields; the
 * analysis summary is attached only if the visitor ticks the box, and they see
 * exactly what will be sent.
 */
export function ConsultForm({ a, summary }: { a: Analysis; summary: string }) {
  const p = a.profile;
  const [v, setV] = useState<QsrConsultInput>({
    fullName: "",
    company: a.sample ? "" : p.businessName,
    email: "",
    phone: "",
    city: a.sample ? "" : p.city,
    concept: a.sample ? "" : p.category === "other" ? p.categoryOther : CATEGORIES[p.category],
    stage: STAGE_MAP[p.stage],
    challenge: "",
    consent: false as unknown as true,
    shareSummary: false,
    summary: "",
  });
  const [honeypot, setHoneypot] = useState("");
  const { status, message, errors, submit, setTurnstileToken } = useFormSubmit("/api/qsr-compass/consult", qsrConsultSchema);
  const set = <K extends keyof QsrConsultInput>(k: K) => (x: QsrConsultInput[K]) => setV((s) => ({ ...s, [k]: x }));

  if (status === "success") return <FormStatusMessage status={status} message={message} />;

  return (
    <form
      noValidate
      className="relative grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        await submit({ ...v, summary: v.shareSummary ? summary : undefined }, honeypot);
      }}
    >
      <Honeypot value={honeypot} onChange={setHoneypot} />
      <Field id="qc-name" label="Name" error={errors.fullName}>
        <TextInput id="qc-name" autoComplete="name" value={v.fullName} onChange={(e) => set("fullName")(e.target.value)} error={errors.fullName} />
      </Field>
      <Field id="qc-company" label="Company" optional error={errors.company}>
        <TextInput id="qc-company" autoComplete="organization" value={v.company ?? ""} onChange={(e) => set("company")(e.target.value)} error={errors.company} />
      </Field>
      <Field id="qc-email" label="Email" error={errors.email}>
        <TextInput id="qc-email" type="email" autoComplete="email" value={v.email} onChange={(e) => set("email")(e.target.value)} error={errors.email} />
      </Field>
      <Field id="qc-phone" label="Phone" optional error={errors.phone}>
        <TextInput id="qc-phone" type="tel" autoComplete="tel" value={v.phone ?? ""} onChange={(e) => set("phone")(e.target.value)} error={errors.phone} />
      </Field>
      <Field id="qc-city" label="City" error={errors.city}>
        <TextInput id="qc-city" value={v.city} onChange={(e) => set("city")(e.target.value)} error={errors.city} />
      </Field>
      <Field id="qc-concept" label="QSR concept" error={errors.concept}>
        <TextInput id="qc-concept" placeholder="e.g. burger takeaway" value={v.concept} onChange={(e) => set("concept")(e.target.value)} error={errors.concept} />
      </Field>
      <Field id="qc-stage" label="Current business stage" error={errors.stage} className="sm:col-span-2">
        <select
          id="qc-stage"
          value={v.stage}
          onChange={(e) => set("stage")(e.target.value as QsrConsultInput["stage"])}
          className="w-full rounded-xl border border-line-strong bg-card px-4 py-3 text-[0.95rem] text-fg focus:border-accent focus:outline-none"
        >
          {qsrStageOptions.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </Field>
      <Field id="qc-challenge" label="Main challenge" error={errors.challenge} className="sm:col-span-2">
        <TextArea id="qc-challenge" rows={4} placeholder="What decision are you trying to make, and what's holding it back?" value={v.challenge} onChange={(e) => set("challenge")(e.target.value)} error={errors.challenge} />
      </Field>
      <div className="rounded-xl border border-line bg-section-tint/60 p-4 sm:col-span-2">
        <label className="flex cursor-pointer items-start gap-3 text-sm text-body">
          <input type="checkbox" className="mt-1 size-4 shrink-0 accent-electric" checked={Boolean(v.shareSummary)} onChange={(e) => set("shareSummary")(e.target.checked)} />
          <span>
            <span className="font-medium text-fg">Include a short summary of my results</span> (optional). Only these lines are sent — no site addresses, rents or financial model:
          </span>
        </label>
        <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-3 font-sans text-xs text-body">{summary}</pre>
      </div>
      <div className="sm:col-span-2">
        <ConsentCheckbox id="qc-consent" checked={Boolean(v.consent)} onChange={(c) => set("consent")(c as true)} error={errors.consent} />
      </div>
      <div className="sm:col-span-2">
        <Turnstile onToken={setTurnstileToken} theme="light" />
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={status === "submitting"} className="inline-flex items-center gap-2 rounded-full bg-electric px-6 py-3 text-sm font-semibold text-white hover:bg-electric-deep disabled:opacity-60">
          {status === "submitting" ? <Spinner /> : <Send aria-hidden className="size-4" />} Request a QSR Feasibility Consultation
        </button>
        <span className="text-xs text-muted">Stage pre-filled from step 1: {STAGES[p.stage]}.</span>
      </div>
      <div className="sm:col-span-2">
        <FormStatusMessage status={status} message={message} />
      </div>
    </form>
  );
}
