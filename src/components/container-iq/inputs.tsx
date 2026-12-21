"use client";

import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const control = "w-full rounded-lg border bg-white px-3 py-2 text-sm text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 disabled:bg-section-tint disabled:text-muted";

/** Numeric input that keeps empty as NaN (so validation can say "required"). */
export function NumberInput({
  id,
  label,
  unit,
  value,
  onChange,
  error,
  min = 0,
  step = "any",
  disabled,
  srOnlyLabel,
  className,
}: {
  id: string;
  label: string;
  unit?: string;
  value: number;
  onChange: (v: number) => void;
  error?: string;
  min?: number;
  step?: number | "any";
  disabled?: boolean;
  srOnlyLabel?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className={cn("mb-1 block text-xs font-medium text-body", srOnlyLabel && "lg:sr-only")}>
        {label}
        {unit && <span className="font-normal text-muted"> ({unit})</span>}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        step={step}
        disabled={disabled}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        className={cn(control, "tabular-nums", error ? "border-danger/70" : "border-line-strong")}
      />
      {error && <FieldError id={`${id}-err`}>{error}</FieldError>}
    </div>
  );
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-1 flex items-start gap-1 text-[11px] leading-snug text-danger">
      <AlertCircle aria-hidden className="mt-px size-3 shrink-0" /> {children}
    </p>
  );
}

export const inputClass = control;

export function Toggle({ id, label, checked, onChange, disabled }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label htmlFor={id} className={cn("inline-flex cursor-pointer items-center gap-2 text-xs text-body", disabled && "cursor-not-allowed opacity-60")}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-4 cursor-pointer accent-electric" />
      {label}
    </label>
  );
}
