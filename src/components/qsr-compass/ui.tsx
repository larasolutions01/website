"use client";

import { useId, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, Info, OctagonX, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Check } from "@/lib/qsr-compass/types";

/** Shared form controls and badges for QSR Compass (light AI Lab surface). */

export const SERIES = ["#2864ff", "#e86a1f", "#7a52e0"] as const;
export const STATUS = { good: "#0f9f6e", warn: "#b77900", bad: "#d6363b", muted: "#8a94a6" } as const;

const control =
  "w-full rounded-lg border border-line-strong bg-white px-3 py-2 text-sm text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1";

export function Label({ htmlFor, children, hint }: { htmlFor?: string; children: ReactNode; hint?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-body">
      {children}
      {hint && <span className="font-normal text-muted"> · {hint}</span>}
    </label>
  );
}

export function NumField({
  label,
  value,
  onChange,
  prefix,
  suffix,
  hint,
  min = 0,
  max,
  step = "any",
  className,
  required,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
  hint?: string;
  min?: number;
  max?: number;
  step?: number | "any";
  className?: string;
  required?: boolean;
}) {
  const id = useId();
  const empty = !Number.isFinite(value);
  return (
    <div className={className}>
      <Label htmlFor={id} hint={hint}>
        {label}
        {required && empty && <span className="ml-1 rounded bg-sunrise/25 px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-[#8a4b00]">needed</span>}
      </Label>
      <div className="relative">
        {prefix && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted">{prefix}</span>}
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={empty ? "" : value}
          placeholder="—"
          onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
          className={cn(control, "tabular-nums", prefix && "pl-7", suffix && "pr-10")}
        />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">{suffix}</span>}
      </div>
    </div>
  );
}

export function TextField({ label, value, onChange, placeholder, hint, className, multiline, maxLength = 300 }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; className?: string; multiline?: boolean; maxLength?: number }) {
  const id = useId();
  return (
    <div className={className}>
      <Label htmlFor={id} hint={hint}>
        {label}
      </Label>
      {multiline ? (
        <textarea id={id} value={value} maxLength={maxLength} rows={2} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={cn(control, "resize-y")} />
      ) : (
        <input id={id} value={value} maxLength={maxLength} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={control} />
      )}
    </div>
  );
}

export function SelectField<K extends string>({ label, value, options, onChange, className, hint }: { label: string; value: K; options: Record<K, string> | [K, string][]; onChange: (v: K) => void; className?: string; hint?: string }) {
  const id = useId();
  const entries = Array.isArray(options) ? options : (Object.entries(options) as [K, string][]);
  return (
    <div className={className}>
      <Label htmlFor={id} hint={hint}>
        {label}
      </Label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as K)} className={control}>
        {entries.map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Multi-select as toggle chips. */
export function Chips<K extends string>({ label, value, options, onChange, hint, order }: { label: string; value: K[]; options: Record<K, string>; onChange: (v: K[]) => void; hint?: string; order?: K[] }) {
  const keys = order ?? (Object.keys(options) as K[]);
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-medium text-body">
        {label}
        {hint && <span className="font-normal text-muted"> · {hint}</span>}
      </legend>
      <div className="flex flex-wrap gap-2">
        {keys.map((k) => {
          const on = value.includes(k);
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm transition-colors",
                on ? "border-electric bg-electric text-white" : "border-line-strong bg-white text-body hover:border-electric/60 hover:text-fg",
              )}
            >
              {options[k]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Single choice as a segmented control. */
export function Segmented<K extends string>({ label, value, options, onChange, size = "md" }: { label: string; value: K; options: [K, string][]; onChange: (v: K) => void; size?: "sm" | "md" }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-medium text-body">{label}</legend>
      <div className="inline-flex flex-wrap gap-1 rounded-xl border border-line bg-section-tint p-1">
        {options.map(([k, v]) => (
          <button
            key={k}
            type="button"
            aria-pressed={value === k}
            onClick={() => onChange(k)}
            className={cn("rounded-lg font-medium transition-colors", size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm", value === k ? "bg-white text-fg shadow-sm" : "text-body hover:text-fg")}
          >
            {v}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** 1–5 rating with an explicit "not assessed" state. */
export function RatingField({ label, value, onChange, hint }: { label: string; value: number; onChange: (v: number) => void; hint?: string }) {
  const set = Number.isFinite(value);
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-medium text-body">
        {label}
        {hint && <span className="font-normal text-muted"> · {hint}</span>}
      </legend>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            aria-label={`${label}: ${n} of 5`}
            onClick={() => onChange(n)}
            className={cn(
              "size-8 rounded-lg border text-sm font-semibold tabular-nums transition-colors",
              set && n <= value ? "border-electric bg-electric text-white" : "border-line-strong bg-white text-body hover:border-electric/60",
            )}
          >
            {n}
          </button>
        ))}
        <button type="button" onClick={() => onChange(NaN)} className={cn("ml-1 rounded-lg px-2 py-1 text-xs", set ? "text-muted hover:text-fg" : "font-medium text-[#8a4b00]")} aria-pressed={!set}>
          {set ? "Clear" : "Not assessed"}
        </button>
      </div>
    </fieldset>
  );
}

export function CheckField({ label, value, onChange, critical }: { label: string; value: Check; onChange: (v: Check) => void; critical?: boolean }) {
  return (
    <div className="flex flex-col gap-2 border-b border-line py-2.5 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-fg">
        {label}
        {critical && <span className="ml-1.5 rounded bg-danger/10 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-danger">critical</span>}
      </p>
      <div className="inline-flex shrink-0 gap-1 rounded-lg border border-line bg-section-tint p-0.5" role="group" aria-label={label}>
        {(
          [
            ["yes", "Yes"],
            ["no", "No"],
            ["unknown", "Not checked"],
          ] as [Check, string][]
        ).map(([k, v]) => (
          <button
            key={k}
            type="button"
            aria-pressed={value === k}
            onClick={() => onChange(k)}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
              value === k ? (k === "yes" ? "bg-success text-white" : k === "no" ? "bg-danger text-white" : "bg-white text-fg shadow-sm") : "text-body hover:text-fg",
            )}
          >
            {v}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Card({ children, className, title, subtitle, action }: { children: ReactNode; className?: string; title?: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-white p-5 shadow-[0_1px_2px_rgba(8,20,39,0.04),0_8px_24px_-12px_rgba(8,20,39,0.10)] sm:p-6", className)}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h3 className="font-display text-lg font-semibold text-fg">{title}</h3>}
            {subtitle && <p className="mt-1 text-sm text-body">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Callout({ tone = "info", children, className }: { tone?: "info" | "warn" | "bad" | "good"; children: ReactNode; className?: string }) {
  const Icon = tone === "warn" ? AlertTriangle : tone === "bad" ? OctagonX : tone === "good" ? CheckCircle2 : Info;
  const cls =
    tone === "warn"
      ? "border-[#fab219]/50 bg-[#fab219]/[0.08] text-fg"
      : tone === "bad"
        ? "border-danger/40 bg-danger/[0.06] text-fg"
        : tone === "good"
          ? "border-success/40 bg-success/[0.06] text-fg"
          : "border-electric/25 bg-electric/[0.05] text-fg";
  const ic = tone === "warn" ? "text-[#a86a00]" : tone === "bad" ? "text-danger" : tone === "good" ? "text-success" : "text-electric";
  return (
    <div className={cn("flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm", cls, className)}>
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", ic)} />
      <div className="min-w-0 space-y-1">{children}</div>
    </div>
  );
}

export type Tone = "good" | "warn" | "bad" | "muted" | "info";

export function Badge({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  const cls = {
    good: "bg-success/12 text-[#0b6b4b]",
    warn: "bg-[#fab219]/20 text-[#7a4f00]",
    bad: "bg-danger/12 text-[#a1262a]",
    muted: "bg-section-tint text-body",
    info: "bg-electric/10 text-electric-deep",
  }[tone];
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold", cls, className)}>{children}</span>;
}

export function EvidenceBadge({ state }: { state: "verified" | "estimated" | "missing" }) {
  if (state === "verified")
    return (
      <Badge tone="good">
        <ShieldCheck aria-hidden className="size-3" /> Verified
      </Badge>
    );
  if (state === "estimated") return <Badge tone="info">User-estimated</Badge>;
  return (
    <Badge tone="warn">
      <CircleDashed aria-hidden className="size-3" /> Missing
    </Badge>
  );
}

export function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: Tone }) {
  const color = tone === "good" ? "text-success" : tone === "bad" ? "text-danger" : tone === "warn" ? "text-[#a86a00]" : "text-fg";
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={cn("mt-1 font-display text-xl font-semibold tabular-nums sm:text-2xl", color)}>{value}</p>
      {note && <p className="mt-1 text-xs leading-snug text-body">{note}</p>}
    </div>
  );
}

export function StepHeader({ n, title, intro }: { n: number; title: string; intro: ReactNode }) {
  return (
    <header className="mb-6">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-electric">Step {n} of 7</p>
      <h2 className="mt-1 font-display text-2xl font-semibold text-fg sm:text-3xl">{title}</h2>
      <div className="mt-2 max-w-3xl text-body">{intro}</div>
    </header>
  );
}

export const inr = (v: number) => (Number.isFinite(v) ? `₹${Math.round(v).toLocaleString("en-IN")}` : "—");
export const signedInr = (v: number) => (Number.isFinite(v) ? `${v < 0 ? "−" : ""}₹${Math.abs(Math.round(v)).toLocaleString("en-IN")}` : "—");
export const lakh = (v: number) =>
  !Number.isFinite(v) ? "—" : Math.abs(v) >= 100000 ? `${v < 0 ? "−" : ""}₹${(Math.abs(v) / 100000).toLocaleString("en-IN", { maximumFractionDigits: 1 })}L` : signedInr(v);
