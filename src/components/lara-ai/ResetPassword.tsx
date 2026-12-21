"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Field, Spinner } from "@/components/forms/fields";
import { buttonClasses } from "@/components/ui/Button";
import { laraAiSupabase } from "@/lib/lara-ai/supabase-browser";
import { PASSWORD_MIN, laraAiPath } from "@/lib/lara-ai/config";
import { useLaraAuth } from "./AuthProvider";
import { LoadingPanel } from "./AuthGate";
import { Notice, Panel, PasswordInput, authErrorMessage } from "./ui";

/** Choose a new password after following a reset link (the link signs you in first). */
export function ResetPassword() {
  const router = useRouter();
  const { status } = useLaraAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (status === "loading") return <LoadingPanel />;
  if (status !== "signed_in")
    return (
      <Panel className="mx-auto max-w-lg text-center">
        <h1 className="font-display text-2xl font-semibold text-fg">This reset link has expired</h1>
        <p className="mt-3 text-body">Reset links work once and expire after a while. Request a new one and open it in this browser.</p>
        <a href={`${laraAiPath()}?mode=forgot`} className={buttonClasses({ className: "mt-6" })}>
          Request a new link
        </a>
      </Panel>
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < PASSWORD_MIN) return setError(`Please use at least ${PASSWORD_MIN} characters.`);
    if (password !== confirm) return setError("The two passwords don't match.");
    setError("");
    setBusy(true);
    const { error: err } = (await laraAiSupabase()?.auth.updateUser({ password })) ?? { error: null };
    setBusy(false);
    if (err) return setError(authErrorMessage(err));
    router.replace(laraAiPath());
  }

  return (
    <Panel className="mx-auto max-w-lg">
      <h1 className="font-display text-2xl font-semibold text-fg">Choose a new password</h1>
      <p className="mt-2 text-body">You&apos;ll stay signed in on this device.</p>
      <form onSubmit={submit} noValidate className="mt-6 space-y-5">
        <Field id="rp-password" label="New password" hint={`At least ${PASSWORD_MIN} characters.`}>
          <PasswordInput id="rp-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field id="rp-confirm" label="Confirm new password">
          <PasswordInput id="rp-confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <button type="submit" className={buttonClasses({ size: "lg", className: "w-full" })} disabled={busy}>
          {busy ? (
            <>
              <Spinner /> Saving…
            </>
          ) : (
            "Save new password"
          )}
        </button>
      </form>
    </Panel>
  );
}
