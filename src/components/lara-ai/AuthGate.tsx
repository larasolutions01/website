"use client";

import type { ReactNode } from "react";
import { Loader2, RotateCcw, Wrench } from "lucide-react";
import { buttonClasses } from "@/components/ui/Button";
import { track } from "@/lib/analytics";
import { useLaraAuth } from "./AuthProvider";
import { AuthScreen } from "./AuthScreen";
import { ProfileForm } from "./ProfileForm";
import { Notice, Panel } from "./ui";

export function LoadingPanel({ label = "Loading the AI Lab…" }: { label?: string }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-live="polite">
      <p className="flex items-center gap-3 text-body">
        <Loader2 aria-hidden className="size-5 animate-spin text-accent" /> {label}
      </p>
    </div>
  );
}

function SetupNotice() {
  return (
    <Panel className="mx-auto max-w-xl text-center">
      <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-accent/10 text-accent">
        <Wrench aria-hidden className="size-7" />
      </span>
      <h1 className="mt-5 font-display text-2xl font-semibold text-fg">AI Lab sign-up is being set up</h1>
      <p className="mt-3 text-body">Free sign-up opens very soon. Please check back shortly.</p>
      <a href="/" className={buttonClasses({ variant: "secondary", className: "mt-6" })}>
        Visit the LARA Solutions website
      </a>
    </Panel>
  );
}

/**
 * Shows its children only to signed-in members with a completed profile.
 * Otherwise: sign-up / sign-in, the one-time profile step, or a status panel.
 * (The API enforces sign-in too; this is the friendly front door.)
 */
export function AuthGate({ next, children }: { next: string; children: ReactNode }) {
  const { status, profileState, setProfile, reloadProfile, signOut } = useLaraAuth();

  if (status === "unconfigured") return <SetupNotice />;
  if (status === "loading") return <LoadingPanel />;
  if (status === "signed_out") return <AuthScreen next={next} />;
  if (profileState.error)
    return (
      <Panel className="mx-auto max-w-xl">
        <Notice tone="error">{profileState.error}</Notice>
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" onClick={reloadProfile} className={buttonClasses({})}>
            <RotateCcw aria-hidden className="size-4" /> Try again
          </button>
          <button type="button" onClick={signOut} className={buttonClasses({ variant: "secondary" })}>
            Sign out
          </button>
        </div>
      </Panel>
    );
  if (profileState.profile === undefined) return <LoadingPanel label="Loading your account…" />;
  if (profileState.profile === null)
    return (
      <Panel className="mx-auto max-w-xl">
        <p className="eyebrow">One last step</p>
        <h1 className="mt-3 font-display text-2xl font-semibold text-fg sm:text-3xl">Tell us a little about you</h1>
        <p className="mt-2 text-body">This sets up your free AI Lab account. Only your name is required.</p>
        <div className="mt-7">
          <ProfileForm
            mode="onboarding"
            email={profileState.email}
            initial={{ fullName: profileState.suggestedName, businessName: "", phone: "", newsletter: false }}
            onSaved={(p, created) => {
              setProfile(p);
              if (created) track("lara_ai_signup", { method: profileState.provider });
            }}
          />
        </div>
      </Panel>
    );
  return <>{children}</>;
}
