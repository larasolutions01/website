"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Field, Spinner, TextInput } from "@/components/forms/fields";
import { buttonClasses } from "@/components/ui/Button";
import { laraAiFetch } from "@/lib/lara-ai/supabase-browser";
import { PROFILE_LIMITS, fieldErrorsOf, profileSchema, type LaraAiProfile } from "@/lib/lara-ai/profile";
import { readAttribution } from "@/lib/analytics";
import { Notice } from "./ui";

interface Props {
  mode: "onboarding" | "account";
  email: string;
  initial: { fullName: string; businessName: string; phone: string; newsletter: boolean };
  onSaved: (profile: LaraAiProfile, created: boolean) => void;
}

/** Name, business, phone and newsletter preference — first-time setup or later edits. */
export function ProfileForm({ mode, email, initial, onSaved }: Props) {
  const [values, setValues] = useState(initial);
  const [acceptTerms, setAcceptTerms] = useState(mode === "account");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const onboarding = mode === "onboarding";

  const set = <K extends keyof typeof values>(k: K, v: (typeof values)[K]) => {
    setValues((p) => ({ ...p, [k]: v }));
    setSaved(false);
    if (errors[k]) setErrors(({ [k]: _x, ...rest }) => rest);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const parsed = profileSchema.safeParse({ ...values, acceptTerms });
    if (!parsed.success) return setErrors(fieldErrorsOf(parsed.error));
    setErrors({});
    setFormError("");
    setBusy(true);
    try {
      const body = onboarding ? { ...parsed.data, attribution: readAttribution() } : parsed.data;
      const res = await laraAiFetch("/api/lara-ai/profile", { method: "PUT", body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as { profile?: LaraAiProfile; created?: boolean; error?: string; fieldErrors?: Record<string, string> };
      if (!res.ok || !data.profile) {
        setErrors(data.fieldErrors ?? {});
        setFormError(data.error ?? "We couldn't save your details. Please try again.");
        return;
      }
      setSaved(true);
      onSaved(data.profile, Boolean(data.created));
    } catch {
      setFormError("Network error — please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field id="pf-email" label="Email">
        <TextInput id="pf-email" value={email} readOnly disabled className="opacity-80" />
      </Field>
      <Field id="pf-name" label="Full name" error={errors.fullName}>
        <TextInput id="pf-name" autoComplete="name" value={values.fullName} maxLength={PROFILE_LIMITS.fullName} onChange={(e) => set("fullName", e.target.value)} error={errors.fullName} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="pf-business" label="Business name" optional error={errors.businessName}>
          <TextInput id="pf-business" autoComplete="organization" value={values.businessName} maxLength={PROFILE_LIMITS.businessName} onChange={(e) => set("businessName", e.target.value)} error={errors.businessName} />
        </Field>
        <Field id="pf-phone" label="Phone / WhatsApp" optional error={errors.phone}>
          <TextInput id="pf-phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="+91 98765 43210" value={values.phone} maxLength={PROFILE_LIMITS.phone} onChange={(e) => set("phone", e.target.value)} error={errors.phone} />
        </Field>
      </div>
      <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-body">
        <input type="checkbox" checked={values.newsletter} onChange={(e) => set("newsletter", e.target.checked)} className="mt-1 size-4 shrink-0 cursor-pointer accent-electric" />
        <span>Send me occasional LARA Solutions tips and updates. (Optional — unsubscribe any time.)</span>
      </label>
      {onboarding && (
        <div>
          <label htmlFor="pf-terms" className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-body">
            <input
              id="pf-terms"
              type="checkbox"
              checked={acceptTerms}
              onChange={(e) => (setAcceptTerms(e.target.checked), errors.acceptTerms && setErrors(({ acceptTerms: _x, ...r }) => r))}
              aria-invalid={Boolean(errors.acceptTerms) || undefined}
              className="mt-1 size-4 shrink-0 cursor-pointer accent-electric"
            />
            <span>
              I agree to the{" "}
              <Link href="/terms" target="_blank" className="font-medium text-accent hover:underline">
                Terms
              </Link>{" "}
              and{" "}
              <Link href="/privacy#ai-tools" target="_blank" className="font-medium text-accent hover:underline">
                Privacy Policy
              </Link>
              .
            </span>
          </label>
          {errors.acceptTerms && (
            <p role="alert" className="mt-1.5 text-xs text-danger">
              {errors.acceptTerms}
            </p>
          )}
        </div>
      )}
      {formError && <Notice tone="error">{formError}</Notice>}
      {saved && !onboarding && <Notice tone="success">Your details are saved.</Notice>}
      <button type="submit" className={buttonClasses({ size: "lg", className: onboarding ? "w-full" : "" })} disabled={busy}>
        {busy ? (
          <>
            <Spinner /> Saving…
          </>
        ) : onboarding ? (
          "Continue to the AI Lab"
        ) : (
          "Save changes"
        )}
      </button>
    </form>
  );
}
