"use client";

import { useActionState, useEffect, useState } from "react";
import { inspectInvite, inviteCode, invitePassword, type InviteState } from "../actions";
import { AuthError, AuthInput, AuthSubmit } from "../login/AuthFields";
import { ROLE_INFO } from "@/lib/staff/roles";

type Invite = NonNullable<Awaited<ReturnType<typeof inspectInvite>>["invite"]>;

/** The link's secret is after the #, so it never reaches server logs or analytics. */
export function InviteForm() {
  const [token, setToken] = useState("");
  const [invite, setInvite] = useState<Invite>();
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    const t = window.location.hash.slice(1);
    let live = true;
    inspectInvite(t).then((r) => {
      if (!live) return;
      setToken(t);
      setInvite(r.invite);
      setProblem(r.error);
    });
    return () => {
      live = false;
    };
  }, []);

  if (problem) return <p role="alert" className="mt-6 text-sm text-[#ff9b9b]">{problem}</p>;
  if (!invite) return <p className="mt-6 text-sm text-white/70">Checking your link…</p>;
  return <Steps token={token} invite={invite} />;
}

function Steps({ token, invite }: { token: string; invite: Invite }) {
  const [pw, pwAction, pwPending] = useActionState<InviteState, FormData>(invitePassword, { step: "password" });
  return pw.step === "code" ? (
    <ScanStep key={pw.factorId} token={token} start={pw} />
  ) : (
    <form action={pwAction} className="mt-6 space-y-4">
      <p className="text-sm text-white/80">
        Hello {invite.name}. {invite.purpose === "reset" ? "Enter your current password to set up a new authenticator." : `You've been invited as ${ROLE_INFO[invite.role].label}. Choose a password of at least 12 characters.`}
      </p>
      <input type="hidden" name="token" value={token} />
      <AuthInput name="email" label="Email" type="email" value={invite.email} readOnly autoComplete="username" />
      <AuthInput name="password" label="Password" type="password" required autoComplete={invite.purpose === "reset" ? "current-password" : "new-password"} invalid={Boolean(pw.error)} />
      {invite.purpose === "invite" && <AuthInput name="repeat" label="Password again" type="password" required autoComplete="new-password" />}
      {invite.purpose === "invite" && <p className="text-xs text-white/60">Already use the AI Lab with this email? Enter that same password.</p>}
      <AuthError>{pw.error}</AuthError>
      <AuthSubmit pending={pwPending}>Continue</AuthSubmit>
    </form>
  );
}

function ScanStep({ token, start }: { token: string; start: Extract<InviteState, { step: "code" }> }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteCode, start);
  if (state.step !== "code") {
    return (
      <div className="mt-6 space-y-3 text-sm">
        <AuthError>{state.error}</AuthError>
        <button type="button" onClick={() => window.location.reload()} className="text-aqua underline">
          Start again
        </button>
      </div>
    );
  }
  return (
    <form action={action} className="mt-6 space-y-4">
      <p className="text-sm text-white/80">Scan this with an authenticator app, such as Google Authenticator or Microsoft Authenticator. Then enter the 6-digit code it shows.</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`data:image/svg+xml;utf8,${encodeURIComponent(state.qrSvg)}`} alt="QR code for your authenticator app" width={200} height={200} className="mx-auto rounded-xl bg-white p-3" />
      <details className="text-sm text-white/70">
        <summary className="cursor-pointer">On this phone, or can&apos;t scan it?</summary>
        <p className="mt-2">Add an account by hand in the app with this key:</p>
        <code className="mt-1 block break-all rounded-lg bg-white/10 p-2 text-white">{state.secret}</code>
      </details>
      <input type="hidden" name="token" value={token} />
      <AuthInput name="code" label="6-digit code" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} invalid={Boolean(state.error)} />
      <AuthError>{state.error}</AuthError>
      <AuthSubmit pending={pending}>Finish and sign in</AuthSubmit>
    </form>
  );
}
