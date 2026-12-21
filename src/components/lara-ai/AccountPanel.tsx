"use client";

import { useState, type FormEvent } from "react";
import { LogOut, Trash2 } from "lucide-react";
import { Field, Spinner, TextInput } from "@/components/forms/fields";
import { buttonClasses } from "@/components/ui/Button";
import { HoldToConfirm } from "@/components/ui/HoldToConfirm";
import { laraAiFetch, laraAiSupabase } from "@/lib/lara-ai/supabase-browser";
import { PASSWORD_MIN } from "@/lib/lara-ai/config";
import { track } from "@/lib/analytics";
import { useLaraAuth } from "./AuthProvider";
import { ProfileForm } from "./ProfileForm";
import { Notice, Panel, PasswordInput, authErrorMessage } from "./ui";

function PasswordSection() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setDone(false);
    if (password.length < PASSWORD_MIN) return setError(`Please use at least ${PASSWORD_MIN} characters.`);
    if (password !== confirm) return setError("The two passwords don't match.");
    setError("");
    setBusy(true);
    const { error: err } = (await laraAiSupabase()?.auth.updateUser({ password })) ?? { error: null };
    setBusy(false);
    if (err) return setError(authErrorMessage(err));
    setPassword("");
    setConfirm("");
    setDone(true);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="ac-password" label="New password" hint={`At least ${PASSWORD_MIN} characters.`}>
          <PasswordInput id="ac-password" autoComplete="new-password" value={password} onChange={(e) => (setPassword(e.target.value), setDone(false))} />
        </Field>
        <Field id="ac-confirm" label="Confirm new password">
          <PasswordInput id="ac-confirm" autoComplete="new-password" value={confirm} onChange={(e) => (setConfirm(e.target.value), setDone(false))} />
        </Field>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {done && <Notice tone="success">Your password has been changed.</Notice>}
      <button type="submit" className={buttonClasses({ variant: "secondary" })} disabled={busy}>
        {busy ? (
          <>
            <Spinner /> Updating…
          </>
        ) : (
          "Change password"
        )}
      </button>
    </form>
  );
}

function DeleteSection() {
  const { signOut } = useLaraAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    setError("");
    try {
      const res = await laraAiFetch("/api/lara-ai/account", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return setError(data.error ?? "We couldn't delete your account. Please try again.");
      track("lara_ai_account_deleted");
      await signOut();
    } catch {
      setError("Network error — please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-2 text-sm font-semibold text-danger hover:underline">
        <Trash2 aria-hidden className="size-4" /> Delete my account
      </button>
    );

  return (
    <div className="space-y-4 rounded-2xl border border-danger/30 bg-danger/[0.05] p-5">
      <p className="text-sm text-fg">This permanently deletes your AI Lab account and the details you gave us. It can&apos;t be undone.</p>
      <Field id="ac-delete" label='Type "DELETE" to confirm'>
        <TextInput id="ac-delete" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-3">
        {busy ? (
          <button type="button" disabled className={buttonClasses({ className: "bg-danger hover:bg-danger" })}>
            <Spinner /> Deleting…
          </button>
        ) : (
          <HoldToConfirm
            onConfirm={remove}
            confirmMessage="Permanently delete your AI Lab account? This can't be undone."
            disabled={typed.trim() !== "DELETE"}
            doneLabel="Deleting…"
            fillClassName="bg-black/25"
            className={buttonClasses({ className: "bg-danger hover:bg-danger" })}
          >
            Hold to delete permanently
          </HoldToConfirm>
        )}
        <button type="button" onClick={() => (setOpen(false), setTyped(""), setError(""))} className={buttonClasses({ variant: "secondary" })}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Account page: details, password (email accounts), sign out, delete. */
export function AccountPanel() {
  const { profileState, setProfile, signOut } = useLaraAuth();
  const p = profileState.profile;
  if (!p) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <p className="eyebrow">Your account</p>
        <h1 className="mt-3 font-display text-3xl font-semibold text-fg">Account settings</h1>
        <p className="mt-2 text-body">
          Signed in with {profileState.provider === "google" ? "Google" : "email and password"} as <strong className="text-fg">{p.email}</strong>.
        </p>
      </div>

      <Panel>
        <h2 className="font-display text-xl font-semibold text-fg">Your details</h2>
        <div className="mt-6">
          <ProfileForm
            key={p.createdAt}
            mode="account"
            email={p.email}
            initial={{ fullName: p.fullName, businessName: p.businessName, phone: p.phone, newsletter: p.newsletter }}
            onSaved={(saved) => setProfile(saved)}
          />
        </div>
      </Panel>

      {profileState.provider === "email" && (
        <Panel>
          <h2 className="font-display text-xl font-semibold text-fg">Password</h2>
          <div className="mt-6">
            <PasswordSection />
          </div>
        </Panel>
      )}

      <Panel className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-fg">Sign out</h2>
            <p className="mt-1 text-sm text-body">Sign out of the AI Lab on this device.</p>
          </div>
          <button type="button" onClick={signOut} className={buttonClasses({ variant: "secondary" })}>
            <LogOut aria-hidden className="size-4" /> Sign out
          </button>
        </div>
        <div className="border-t border-line pt-6">
          <DeleteSection />
        </div>
      </Panel>
    </div>
  );
}
