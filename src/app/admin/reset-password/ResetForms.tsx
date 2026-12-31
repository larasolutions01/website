"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useState, type FormEvent } from "react";
import { forgotPassword, resetPassword, type ForgotState, type ResetState } from "../actions";
import { AuthError, AuthInput, AuthSubmit } from "../login/AuthFields";

const LINK = "inline-flex min-h-9 items-center text-sm text-white/70 underline hover:text-white";
/** Submit without React clearing the form, so a wrong code doesn't mean typing the password again. */
const submit = (action: (f: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  startTransition(() => action(data));
};

/** With a secret after the # (from the email): choose a password. Without one: ask for the email. */
export function ResetForms() {
  // Kept here, because Next drops the # part of the address after the first try.
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setToken(window.location.hash.slice(1));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  if (token === null) return <p className="mt-6 text-sm text-white/70">Loading…</p>;
  return token ? <ChooseForm key={token} token={token} onNewLink={() => setToken("")} /> : <AskForm />;
}

function AskForm() {
  const [state, action, pending] = useActionState<ForgotState, FormData>(forgotPassword, {});
  if (state.sentTo)
    return (
      <div role="status" className="mt-6 space-y-3 text-sm text-white/80">
        <p>
          If <strong className="break-words text-white">{state.sentTo}</strong> has a staff login, a link is on its way. Open it within the hour.
        </p>
        <p>Nothing after a few minutes? Check your spam folder, then the spelling of your email. AI Lab accounts don&apos;t get a link from here.</p>
        <Link href="/admin/login" className={LINK}>Back to sign in</Link>
      </div>
    );
  return (
    <form onSubmit={submit(action)} className="mt-6 space-y-4">
      <p className="text-sm text-white/80">We&apos;ll email you a link. You&apos;ll also need your authenticator app.</p>
      <AuthInput name="email" label="Email" type="email" required autoComplete="username" invalid={Boolean(state.error)} />
      <AuthError>{state.error}</AuthError>
      <AuthSubmit pending={pending}>Email me a link</AuthSubmit>
      <Link href="/admin/login" className={LINK}>Back to sign in</Link>
    </form>
  );
}

function ChooseForm({ token, onNewLink }: { token: string; onNewLink: () => void }) {
  const [state, action, pending] = useActionState<ResetState, FormData>(resetPassword, {});
  if (state.restart)
    return (
      <div className="mt-6 space-y-3">
        <AuthError>{state.error}</AuthError>
        <button type="button" onClick={onNewLink} className={LINK}>Get a new link</button>
      </div>
    );
  return (
    <form onSubmit={submit(action)} className="mt-6 space-y-4">
      <p className="text-sm text-white/80">Choose a password of at least 12 characters. You&apos;ll be signed out everywhere else.</p>
      <input type="hidden" name="token" value={token} />
      <AuthInput name="password" label="New password" type="password" required minLength={12} autoComplete="new-password" />
      <AuthInput name="repeat" label="New password again" type="password" required autoComplete="new-password" />
      <AuthInput name="code" label="6-digit code from your authenticator app" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} />
      <AuthError>{state.error}</AuthError>
      <AuthSubmit pending={pending}>Save and sign in</AuthSubmit>
    </form>
  );
}
