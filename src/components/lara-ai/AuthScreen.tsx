"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Check, MailCheck, Sparkles } from "lucide-react";
import { Field, Spinner, TextInput } from "@/components/forms/fields";
import { Turnstile } from "@/components/forms/Turnstile";
import { buttonClasses } from "@/components/ui/Button";
import { ToolIcon } from "@/components/ai-tools/ToolCard";
import { aiTools } from "@/lib/ai-tools/registry";
import { laraAiSupabase } from "@/lib/lara-ai/supabase-browser";
import { PASSWORD_MIN, authCallbackUrl, googleSignInEnabled, laraAiPath } from "@/lib/lara-ai/config";
import { PROFILE_LIMITS, fieldErrorsOf, profileSchema } from "@/lib/lara-ai/profile";
import { readAttribution, track } from "@/lib/analytics";
import { EMAIL_RE, GoogleButton, Notice, OrDivider, Panel, PasswordInput, authErrorMessage } from "./ui";

export type AuthMode = "sign-up" | "sign-in" | "forgot";
type View = AuthMode | "check-email" | "reset-sent";

const captchaRequired = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

function Checkbox({ id, checked, onChange, error, children }: { id: string; checked: boolean; onChange: (v: boolean) => void; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-body">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-1 size-4 shrink-0 cursor-pointer rounded border-line-strong accent-electric"
        />
        <span>{children}</span>
      </label>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Marketing panel beside the form: what the AI Lab is and what's inside. */
function Intro() {
  return (
    <div className="relative overflow-hidden rounded-3xl bg-[radial-gradient(120%_120%_at_0%_0%,#1b3a8f_0%,#0b1f45_45%,#081427_100%)] p-7 text-white sm:p-10">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-aqua/25 blur-[90px]" />
      <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-aqua">
        <Sparkles aria-hidden className="size-3.5" /> LARA AI Lab
      </p>
      <h1 className="mt-5 font-display text-3xl font-semibold leading-tight sm:text-4xl">One free account. Every LARA tool.</h1>
      <p className="mt-4 max-w-md text-white/75">Plan container loads with ContainerIQ, and write captions, emails, bios and SEO copy or get growth ideas in seconds. Create a free account to use them all.</p>
      <ul className="mt-7 space-y-3">
        {aiTools.map((t) => (
          <li key={t.slug} className="flex items-center gap-3">
            <ToolIcon name={t.icon} className="size-9 rounded-xl shadow-none" />
            <span>
              <span className="block text-sm font-semibold">{t.name}</span>
              <span className="block text-xs text-white/65">{t.returns}</span>
            </span>
          </li>
        ))}
      </ul>
      <ul className="mt-8 grid gap-2 text-sm text-white/80 sm:grid-cols-2">
        {["Free account, no card", "Results in seconds", "Copy with one click", "We don't store what you generate"].map((b) => (
          <li key={b} className="flex items-center gap-2">
            <Check aria-hidden className="size-4 text-fresh" /> {b}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AuthScreen({ next, initialMode = "sign-up" }: { next: string; initialMode?: AuthMode }) {
  const [view, setView] = useState<View>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [phone, setPhone] = useState("");
  const [newsletter, setNewsletter] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [captcha, setCaptcha] = useState<string | undefined>();
  const [captchaKey, setCaptchaKey] = useState(0);
  const [resendIn, setResendIn] = useState(0);
  const onCaptcha = useCallback((t: string | undefined) => setCaptcha(t), []);

  // Deep links such as /ai-lab?mode=sign-in.
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("mode");
    if (m === "sign-in" || m === "sign-up" || m === "forgot") setView(m);
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  const go = (v: View) => {
    setView(v);
    setErrors({});
    setFormError("");
    setNeedsConfirm(false);
  };
  const resetCaptcha = () => {
    setCaptcha(undefined);
    setCaptchaKey((k) => k + 1);
  };
  const clearError = (k: string) => errors[k] && setErrors(({ [k]: _x, ...rest }) => rest);
  const callback = (to: string) => authCallbackUrl(window.location.origin, to);
  const sb = laraAiSupabase();

  const checkCaptcha = () => {
    if (captchaRequired && !captcha) {
      setFormError("Please complete the security check.");
      return false;
    }
    return true;
  };

  async function google() {
    if (!sb) return;
    setFormError("");
    setGoogleBusy(true);
    track("lara_ai_google_start");
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: callback(next) } });
    if (error) {
      setFormError(authErrorMessage(error));
      setGoogleBusy(false);
    }
  }

  async function signUp(e: FormEvent) {
    e.preventDefault();
    if (!sb || busy) return;
    const errs: Record<string, string> = {};
    const p = profileSchema.safeParse({ fullName, businessName, phone, newsletter, acceptTerms });
    if (!p.success) Object.assign(errs, fieldErrorsOf(p.error));
    if (!EMAIL_RE.test(email.trim())) errs.email = "Please enter a valid email address.";
    if (password.length < PASSWORD_MIN) errs.password = `Please use at least ${PASSWORD_MIN} characters.`;
    setErrors(errs);
    setFormError("");
    if (Object.keys(errs).length || !p.success || !checkCaptcha()) return;
    setBusy(true);
    const { data, error } = await sb.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: callback(next),
        captchaToken: captcha,
        data: {
          full_name: p.data.fullName,
          business_name: p.data.businessName,
          phone: p.data.phone,
          newsletter: p.data.newsletter,
          accept_terms: true,
          lara_signup_form: true,
          signup_attribution: readAttribution() ?? null,
        },
      },
    });
    setBusy(false);
    resetCaptcha();
    if (error) return setFormError(authErrorMessage(error));
    if (data.user && (data.user.identities?.length ?? 0) === 0) return setFormError("An account with this email already exists. Please sign in instead.");
    track("lara_ai_sign_up_submit", { method: "email" });
    if (!data.session) {
      setResendIn(60);
      go("check-email");
    }
    // With a session (email confirmation off), the app opens straight away.
  }

  async function signIn(e: FormEvent) {
    e.preventDefault();
    if (!sb || busy) return;
    const errs: Record<string, string> = {};
    if (!EMAIL_RE.test(email.trim())) errs.email = "Please enter a valid email address.";
    if (!password) errs.password = "Please enter your password.";
    setErrors(errs);
    setFormError("");
    setNeedsConfirm(false);
    if (Object.keys(errs).length || !checkCaptcha()) return;
    setBusy(true);
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password, options: { captchaToken: captcha } });
    setBusy(false);
    resetCaptcha();
    if (error) {
      setFormError(authErrorMessage(error));
      if (error.code === "email_not_confirmed" || /not confirmed/i.test(error.message)) setNeedsConfirm(true);
      return;
    }
    track("lara_ai_sign_in", { method: "email" });
  }

  async function forgot(e: FormEvent) {
    e.preventDefault();
    if (!sb || busy) return;
    if (!EMAIL_RE.test(email.trim())) return setErrors({ email: "Please enter a valid email address." });
    setErrors({});
    setFormError("");
    if (!checkCaptcha()) return;
    setBusy(true);
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: callback(laraAiPath("reset-password")), captchaToken: captcha });
    setBusy(false);
    resetCaptcha();
    if (error && error.status === 429) return setFormError(authErrorMessage(error));
    go("reset-sent"); // Same message whether or not the account exists.
  }

  async function resend() {
    if (!sb || resendIn > 0) return;
    setFormError("");
    const { error } = await sb.auth.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: callback(next), captchaToken: captcha } });
    resetCaptcha();
    if (error) return setFormError(authErrorMessage(error));
    setResendIn(60);
    setNeedsConfirm(false);
    if (view !== "check-email") go("check-email");
  }

  const captchaBox = captchaRequired && <Turnstile key={captchaKey} onToken={onCaptcha} theme="light" />;
  const googleBlock = googleSignInEnabled && (
    <>
      <GoogleButton onClick={google} busy={googleBusy} label={view === "sign-in" ? "Sign in with Google" : "Continue with Google"} />
      <OrDivider />
    </>
  );
  const submit = (label: string, busyLabel: string) => (
    <button type="submit" className={buttonClasses({ size: "lg", className: "w-full" })} disabled={busy}>
      {busy ? (
        <>
          <Spinner /> {busyLabel}
        </>
      ) : (
        label
      )}
    </button>
  );

  let body: React.ReactNode;
  if (view === "check-email" || view === "reset-sent") {
    const isReset = view === "reset-sent";
    body = (
      <div className="text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-accent/10 text-accent">
          <MailCheck aria-hidden className="size-7" />
        </span>
        <h2 className="mt-5 font-display text-2xl font-semibold text-fg">Check your inbox</h2>
        <p className="mt-3 text-body">
          {isReset ? (
            <>If there&apos;s an AI Lab account for <strong className="text-fg">{email.trim()}</strong>, we&apos;ve sent a link to choose a new password.</>
          ) : (
            <>We&apos;ve sent a confirmation link to <strong className="text-fg">{email.trim()}</strong>. Open it to activate your free account.</>
          )}
        </p>
        <p className="mt-2 text-sm text-muted">Can&apos;t find it? Check your spam or promotions folder.</p>
        {formError && <Notice tone="error" className="mt-5 text-left">{formError}</Notice>}
        {!isReset && (
          <div className="mt-6 space-y-3">
            {captchaBox}
            <button type="button" onClick={resend} disabled={resendIn > 0} className={buttonClasses({ variant: "secondary", className: "w-full" })}>
              {resendIn > 0 ? `Resend email in ${resendIn}s` : "Resend email"}
            </button>
          </div>
        )}
        <button type="button" onClick={() => go(isReset ? "sign-in" : "sign-up")} className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
          <ArrowLeft aria-hidden className="size-4" /> {isReset ? "Back to sign in" : "Use a different email"}
        </button>
      </div>
    );
  } else if (view === "sign-up") {
    body = (
      <form onSubmit={signUp} noValidate className="space-y-5">
        <div>
          <h2 className="font-display text-2xl font-semibold text-fg">Create your free account</h2>
          <p className="mt-1.5 text-sm text-body">Takes under a minute. No card needed.</p>
        </div>
        {googleBlock}
        <Field id="su-name" label="Full name" error={errors.fullName}>
          <TextInput id="su-name" autoComplete="name" value={fullName} maxLength={PROFILE_LIMITS.fullName} onChange={(e) => (setFullName(e.target.value), clearError("fullName"))} error={errors.fullName} />
        </Field>
        <Field id="su-email" label="Work email" error={errors.email}>
          <TextInput id="su-email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => (setEmail(e.target.value), clearError("email"))} error={errors.email} />
        </Field>
        <Field id="su-password" label="Password" error={errors.password} hint={`At least ${PASSWORD_MIN} characters.`}>
          <PasswordInput id="su-password" autoComplete="new-password" value={password} onChange={(e) => (setPassword(e.target.value), clearError("password"))} error={errors.password} hint={`At least ${PASSWORD_MIN} characters.`} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="su-business" label="Business name" optional error={errors.businessName}>
            <TextInput id="su-business" autoComplete="organization" value={businessName} maxLength={PROFILE_LIMITS.businessName} onChange={(e) => (setBusinessName(e.target.value), clearError("businessName"))} error={errors.businessName} />
          </Field>
          <Field id="su-phone" label="Phone / WhatsApp" optional error={errors.phone}>
            <TextInput id="su-phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="+91 98765 43210" value={phone} maxLength={PROFILE_LIMITS.phone} onChange={(e) => (setPhone(e.target.value), clearError("phone"))} error={errors.phone} />
          </Field>
        </div>
        <Checkbox id="su-newsletter" checked={newsletter} onChange={setNewsletter}>
          Send me occasional LARA Solutions tips and updates. (Optional — unsubscribe any time.)
        </Checkbox>
        <Checkbox id="su-terms" checked={acceptTerms} onChange={(v) => (setAcceptTerms(v), clearError("acceptTerms"))} error={errors.acceptTerms}>
          I agree to the{" "}
          <Link href="/terms" target="_blank" className="font-medium text-accent underline-offset-2 hover:underline">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy#ai-tools" target="_blank" className="font-medium text-accent underline-offset-2 hover:underline">
            Privacy Policy
          </Link>
          .
        </Checkbox>
        {captchaBox}
        {formError && <Notice tone="error">{formError}</Notice>}
        {submit("Create free account", "Creating your account…")}
        <p className="text-center text-sm text-body">
          Already have an account?{" "}
          <button type="button" onClick={() => go("sign-in")} className="font-semibold text-accent hover:underline">
            Sign in
          </button>
        </p>
      </form>
    );
  } else if (view === "sign-in") {
    body = (
      <form onSubmit={signIn} noValidate className="space-y-5">
        <div>
          <h2 className="font-display text-2xl font-semibold text-fg">Welcome back</h2>
          <p className="mt-1.5 text-sm text-body">Sign in to use the AI Lab.</p>
        </div>
        {googleBlock}
        <Field id="si-email" label="Email" error={errors.email}>
          <TextInput id="si-email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => (setEmail(e.target.value), clearError("email"))} error={errors.email} />
        </Field>
        <Field id="si-password" label="Password" error={errors.password}>
          <PasswordInput id="si-password" autoComplete="current-password" value={password} onChange={(e) => (setPassword(e.target.value), clearError("password"))} error={errors.password} />
        </Field>
        <div className="-mt-2 text-right">
          <button type="button" onClick={() => go("forgot")} className="text-sm font-medium text-accent hover:underline">
            Forgot password?
          </button>
        </div>
        {captchaBox}
        {formError && (
          <Notice tone="error">
            {formError}
            {needsConfirm && (
              <button type="button" onClick={resend} className="ml-1 font-semibold text-accent hover:underline">
                Resend confirmation email
              </button>
            )}
          </Notice>
        )}
        {submit("Sign in", "Signing in…")}
        <p className="text-center text-sm text-body">
          New to the AI Lab?{" "}
          <button type="button" onClick={() => go("sign-up")} className="font-semibold text-accent hover:underline">
            Create a free account
          </button>
        </p>
      </form>
    );
  } else {
    body = (
      <form onSubmit={forgot} noValidate className="space-y-5">
        <div>
          <h2 className="font-display text-2xl font-semibold text-fg">Reset your password</h2>
          <p className="mt-1.5 text-sm text-body">Enter your account email and we&apos;ll send you a reset link.</p>
        </div>
        <Field id="fp-email" label="Email" error={errors.email}>
          <TextInput id="fp-email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => (setEmail(e.target.value), clearError("email"))} error={errors.email} />
        </Field>
        {captchaBox}
        {formError && <Notice tone="error">{formError}</Notice>}
        {submit("Send reset link", "Sending…")}
        <button type="button" onClick={() => go("sign-in")} className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
          <ArrowLeft aria-hidden className="size-4" /> Back to sign in
        </button>
      </form>
    );
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.05fr_1fr] lg:gap-10">
      <div className="order-2 lg:order-1 lg:sticky lg:top-24">
        <Intro />
      </div>
      <Panel className="order-1 lg:order-2">{body}</Panel>
    </div>
  );
}
