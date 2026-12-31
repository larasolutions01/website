"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/forms/fields";

export function AuthInput({ name, label, invalid, ...rest }: { name: string; label: string; invalid?: boolean } & Omit<ComponentProps<"input">, "id">) {
  const id = useId(); // two forms on the sign-in page each have a "password"
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-medium text-white">
        {label}
      </label>
      <input
        id={id}
        name={name}
        aria-invalid={invalid || undefined}
        className="w-full rounded-xl border border-white/20 bg-white/5 px-4 py-3 text-white read-only:text-white/60 focus:border-aqua focus:outline-none"
        {...rest}
      />
    </div>
  );
}

export function AuthError({ children }: { children?: ReactNode }) {
  return children ? (
    <p role="alert" className="text-sm text-[#ff9b9b]">
      {children}
    </p>
  ) : null;
}

export function AuthSubmit({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <Button type="submit" disabled={pending} className="w-full">
      {pending ? <Spinner /> : <Lock aria-hidden className="size-4" />} {children}
    </Button>
  );
}
