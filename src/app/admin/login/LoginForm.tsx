"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { login, staffCode, staffSignIn, type LoginState, type SignInState } from "../actions";
import { AuthError, AuthInput, AuthSubmit } from "./AuthFields";

/** Email and password, then the authenticator code. */
export function StaffLoginForm() {
  const [round, setRound] = useState(0);
  return <SignInSteps key={round} onRestart={() => setRound((n) => n + 1)} />;
}

function SignInSteps({ onRestart }: { onRestart: () => void }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(staffSignIn, { step: "password" });
  if (state.step === "code") return <CodeStep onRestart={onRestart} />;
  return (
    <form action={action} className="mt-8 space-y-4">
      <AuthInput name="email" label="Email" type="email" required autoComplete="username" invalid={Boolean(state.error)} />
      <AuthInput name="password" label="Password" type="password" required autoComplete="current-password" invalid={Boolean(state.error)} />
      <AuthError>{state.error}</AuthError>
      <AuthSubmit pending={pending}>Continue</AuthSubmit>
      <Link href="/admin/reset-password" className="inline-flex min-h-9 items-center text-sm text-white/70 underline hover:text-white">
        Forgot your password?
      </Link>
    </form>
  );
}

function CodeStep({ onRestart }: { onRestart: () => void }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(staffCode, { step: "code" });
  const over = state.step === "password";
  return (
    <form action={action} className="mt-8 space-y-4">
      {!over && <AuthInput name="code" label="6-digit code from your authenticator app" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={7} invalid={Boolean(state.error)} />}
      <AuthError>{state.error}</AuthError>
      {!over && <AuthSubmit pending={pending}>Sign in</AuthSubmit>}
      <button type="button" onClick={onRestart} className="min-h-9 text-sm text-white/70 underline hover:text-white">
        Start again
      </button>
    </form>
  );
}

/** The old shared password. Opens Insights, Leads and Members only. */
export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  return (
    <form action={action} className="mt-4 space-y-4">
      <AuthInput name="password" label="Shared password" type="password" required autoComplete="off" invalid={Boolean(state.error)} />
      <AuthError>{state.error}</AuthError>
      <AuthSubmit pending={pending}>Sign in with the shared password</AuthSubmit>
    </form>
  );
}
