"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import { buttonClasses } from "@/components/ui/Button";
import { laraAiSupabase } from "@/lib/lara-ai/supabase-browser";
import { laraAiPath, safeNext } from "@/lib/lara-ai/config";
import { track } from "@/lib/analytics";
import { LoadingPanel } from "./AuthGate";
import { Notice, Panel } from "./ui";

const OTP_TYPES = new Set(["signup", "email", "recovery", "invite", "magiclink", "email_change"]);

/**
 * Landing page for Google sign-in and email links (confirm email, reset password).
 * Handles both link styles Supabase can send:
 *  - ?code=…              (PKCE: Google, or the default email templates)
 *  - ?token_hash=…&type=… (custom email templates; works on any device)
 */
export function AuthCallback() {
  const router = useRouter();
  const ran = useRef(false);
  const [problem, setProblem] = useState<{ title: string; body: string } | null>(null);

  useEffect(() => {
    if (ran.current) return; // React dev mode runs effects twice; a code can only be used once.
    ran.current = true;
    const sb = laraAiSupabase();
    if (!sb) return router.replace(laraAiPath());

    const q = new URLSearchParams(window.location.search);
    const h = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const next = safeNext(q.get("next"));
    const err = q.get("error_description") || h.get("error_description") || q.get("error") || h.get("error");
    const code = q.get("code");
    const tokenHash = q.get("token_hash");
    const type = q.get("type");

    (async () => {
      if (err) {
        const expired = /expired|invalid/i.test(err);
        setProblem({
          title: expired ? "This link has expired" : "We couldn't sign you in",
          body: expired ? "Links work once and expire after a while. Please sign in, or request a new link." : err.replace(/\+/g, " "),
        });
        return;
      }
      if (code) {
        const { error } = await sb.auth.exchangeCodeForSession(code);
        if (error) {
          // Usually: the email link was opened in a different browser. The email is confirmed anyway.
          setProblem({ title: "Almost there", body: "Your email is confirmed. Please sign in to continue — use the same browser next time to skip this step." });
          return;
        }
        track("lara_ai_auth_callback", { via: "code" });
        return router.replace(next);
      }
      if (tokenHash && type && OTP_TYPES.has(type)) {
        const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: type as EmailOtpType });
        if (error) {
          setProblem({ title: "This link has expired", body: "Links work once and expire after a while. Please sign in, or request a new link." });
          return;
        }
        track("lara_ai_auth_callback", { via: "token_hash", type });
        return router.replace(type === "recovery" ? laraAiPath("reset-password") : next);
      }
      router.replace(next);
    })();
  }, [router]);

  if (!problem) return <LoadingPanel label="Signing you in…" />;
  return (
    <Panel className="mx-auto max-w-lg text-center">
      <h1 className="font-display text-2xl font-semibold text-fg">{problem.title}</h1>
      <Notice tone="info" className="mt-5 text-left">
        {problem.body}
      </Notice>
      <a href={`${laraAiPath()}?mode=sign-in`} className={buttonClasses({ className: "mt-6" })}>
        Go to sign in
      </a>
    </Panel>
  );
}
