"use client";

import { startTransition, useActionState, useEffect, useRef, type ComponentProps, type FormEvent } from "react";
import { Field, FormStatusMessage, TextArea, TextInput } from "@/components/forms/fields";
import type { FormState } from "@/app/admin/accounts/actions";
import { cn } from "@/lib/utils";

export const smallButton = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-white px-3 py-1.5 text-sm font-semibold text-fg hover:border-accent disabled:opacity-60";
const compact = "h-11 px-3! py-2!"; // "!" because the shared field styles set their own padding

/**
 * Runs an Accounts action from a form. Sent by hand rather than with
 * <form action>, because React empties a form after an action and a refused
 * save must keep what was typed.
 */
export function useAccountsForm(action: (prev: FormState, f: FormData) => Promise<FormState>) {
  const [state, dispatch, pending] = useActionState<FormState, FormData>(action, {});
  const form = useRef<HTMLFormElement>(null);
  const send = (f: FormData) => startTransition(() => dispatch(f));
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    send(new FormData(e.currentTarget));
  };
  useEffect(() => {
    const first = form.current?.querySelector<HTMLElement>("[aria-invalid=true]");
    if (state.errors) first?.focus();
  }, [state]);
  return { state, pending, onSubmit, send, form };
}

/** The result of the last save. Field problems are marked on the fields themselves. */
export function Result({ state, className }: { state: FormState; className?: string }) {
  if (!state.error && !state.done) return null;
  return (
    <div className={cn("mt-4", className)}>
      <FormStatusMessage status={state.error ? "error" : "success"} message={state.error ?? state.done ?? ""} />
    </div>
  );
}

type Common = { id: string; label: string; errors?: Record<string, string>; hint?: string; optional?: boolean; className?: string };
export function Input({ id, label, errors, hint, optional, className, ...rest }: Common & Omit<ComponentProps<"input">, "id" | "className">) {
  return (
    <Field id={id} label={label} error={errors?.[id]} hint={hint} optional={optional} className={className}>
      <TextInput id={id} error={errors?.[id]} hint={hint} autoComplete="off" className={compact} {...rest} />
    </Field>
  );
}
export function Area({ id, label, errors, hint, optional, className, rows = 3, ...rest }: Common & Omit<ComponentProps<"textarea">, "id" | "className">) {
  return (
    <Field id={id} label={label} error={errors?.[id]} hint={hint} optional={optional} className={className}>
      <TextArea id={id} error={errors?.[id]} hint={hint} rows={rows} className="min-h-0! px-3! py-2!" {...rest} />
    </Field>
  );
}
export interface Option {
  value: string;
  label: string;
}
export function Choice({ id, label, errors, hint, optional, className, options, placeholder, ...rest }: Common & { options: Option[]; placeholder?: string } & Omit<ComponentProps<"select">, "id" | "className">) {
  const error = errors?.[id];
  return (
    <Field id={id} label={label} error={error} hint={hint} optional={optional} className={className}>
      <select
        id={id}
        name={id}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn("w-full rounded-xl border bg-white text-[0.95rem] text-fg", compact, error ? "border-danger/70" : "border-line-strong")}
        {...rest}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
