/**
 * Server-only Supabase calls for staff logins (REST, no SDK, like the rest of
 * the site). Passwords and authenticator codes are checked by Supabase Auth;
 * roles, sessions, invites and the log live in supabase/migrations/0004_staff.sql.
 */
import { serviceRest } from "@/lib/server/supabase-admin";

/** Supabase couldn't be reached or answered unexpectedly. */
export class StaffServiceError extends Error {
  name = "StaffServiceError";
}
/** A staff rule said no. `code` is the message raised in 0004_staff.sql, e.g. LAST_OWNER. */
export class StaffRuleError extends Error {
  name = "StaffRuleError";
  constructor(public code: string) {
    super(code);
  }
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
/** A random 256-bit value for a cookie or link. Only its hash is stored. */
export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const hashToken = async (token: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));

function service() {
  const svc = serviceRest();
  if (!svc) throw new StaffServiceError("Supabase service access is not configured");
  return svc;
}

async function send(url: string, init: RequestInit) {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(8000) });
  } catch (e) {
    throw new StaffServiceError(`Supabase request failed: ${(e as Error)?.message ?? e}`);
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON: handled by status */
  }
  return { status: res.status, ok: res.ok, body };
}

/** Call one of the staff_* database functions. */
export async function staffRpc<T = null>(fn: string, args: Record<string, unknown>): Promise<T> {
  const svc = service();
  const r = await send(`${svc.url}/rest/v1/rpc/${fn}`, { method: "POST", headers: svc.headers, body: JSON.stringify(args) });
  if (r.ok) return r.body as T;
  const err = r.body as { code?: string; message?: string } | null;
  if (err?.code === "P0001" && err.message) throw new StaffRuleError(err.message);
  throw new StaffServiceError(`${fn} responded ${r.status} ${err?.code ?? ""}`);
}

// ── Supabase Auth ──────────────────────────────────────────────────────────

interface AuthReply {
  access_token?: string;
  user?: { id: string; email?: string };
  id?: string;
  email?: string;
  error_code?: string;
  hashed_token?: string;
  totp?: { qr_code: string; secret: string };
}

async function authCall(path: string, method: "GET" | "POST" | "PUT" | "DELETE", { token, body }: { token?: string; body?: unknown } = {}) {
  const svc = service();
  const r = await send(`${svc.url}/auth/v1/${path}`, {
    method,
    headers: { ...svc.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (r.status === 429) throw new StaffServiceError("Supabase Auth is limiting requests");
  if (r.status >= 500) throw new StaffServiceError(`Supabase Auth ${path.split("?")[0]} responded ${r.status}`);
  return { status: r.status, ok: r.ok, body: (r.body ?? {}) as AuthReply };
}

export interface PasswordSession {
  accessToken: string;
  userId: string;
  email: string;
}

/** Check an email and password. Null if they don't match. This alone never grants access. */
export async function checkEmailPassword(email: string, password: string): Promise<PasswordSession | null> {
  const r = await authCall("token?grant_type=password", "POST", { body: { email, password } });
  if (!r.ok) {
    if (["invalid_credentials", "email_not_confirmed", "user_banned"].includes(r.body.error_code ?? "")) return null;
    throw new StaffServiceError(`Password check responded ${r.status} ${r.body.error_code ?? ""}`);
  }
  if (!r.body.access_token || !r.body.user?.id) throw new StaffServiceError("Password check returned no session");
  return { accessToken: r.body.access_token, userId: r.body.user.id, email: r.body.user.email ?? email };
}

/** The person a pending (password-checked) token belongs to, or null if it expired or was made up. */
export async function pendingUser(accessToken: string) {
  const r = await authCall("user", "GET", { token: accessToken });
  return r.ok && r.body.id ? { userId: r.body.id, email: r.body.email ?? "" } : null;
}

/** Create a login for an invited person. "exists" if that email already has one (for example in the AI Lab). */
export async function createLogin(email: string, password: string): Promise<"created" | "exists" | "weak"> {
  // staff_only keeps these logins out of the AI Lab's "didn't finish sign-up" figures.
  const r = await authCall("admin/users", "POST", { body: { email, password, email_confirm: true, app_metadata: { staff_only: true } } });
  if (r.ok) return "created";
  if (r.body.error_code === "email_exists" || r.body.error_code === "user_already_exists") return "exists";
  if (r.body.error_code === "weak_password") return "weak";
  throw new StaffServiceError(`Creating a login responded ${r.status} ${r.body.error_code ?? ""}`);
}

/** Start a fresh authenticator set-up, replacing any earlier one. */
export async function enrolAuthenticator({ accessToken, userId }: PasswordSession) {
  const list = await authCall(`admin/users/${userId}/factors`, "GET");
  if (!list.ok) throw new StaffServiceError(`Listing authenticators responded ${list.status}`);
  for (const f of (Array.isArray(list.body) ? list.body : []) as { id: string }[]) {
    const del = await authCall(`admin/users/${userId}/factors/${f.id}`, "DELETE");
    if (!del.ok && del.status !== 404) throw new StaffServiceError(`Removing an authenticator responded ${del.status}`);
  }
  const r = await authCall("factors", "POST", { token: accessToken, body: { factor_type: "totp", issuer: "LARA Admin", friendly_name: "LARA Admin" } });
  if (!r.ok || !r.body.id || !r.body.totp) throw new StaffServiceError(`Authenticator set-up responded ${r.status} ${r.body.error_code ?? ""}`);
  return { factorId: r.body.id, qrSvg: r.body.totp.qr_code, secret: r.body.totp.secret };
}

/** Check a 6-digit code against one particular authenticator. Null if it's wrong or expired. */
export async function checkCode(accessToken: string, factorId: string, code: string) {
  const ch = await authCall(`factors/${factorId}/challenge`, "POST", { token: accessToken, body: {} });
  if (!ch.ok || !ch.body.id) {
    if (ch.status === 401 || ch.status === 403 || ch.status === 404) return null;
    throw new StaffServiceError(`Authenticator challenge responded ${ch.status} ${ch.body.error_code ?? ""}`);
  }
  const r = await authCall(`factors/${factorId}/verify`, "POST", { token: accessToken, body: { challenge_id: ch.body.id, code } });
  if (r.ok && r.body.access_token && r.body.user?.id) return { accessToken: r.body.access_token, userId: r.body.user.id, email: r.body.user.email ?? "" };
  if (r.status >= 400 && r.status < 500) return null;
  throw new StaffServiceError(`Authenticator check responded ${r.status}`);
}

// ── Forgotten passwords ────────────────────────────────────────────────────

/** A one-time code proving someone can read this inbox. Supabase sends nothing; we put it in our own email. */
export async function createResetToken(email: string) {
  const r = await authCall("admin/generate_link", "POST", { body: { type: "recovery", email } });
  if (!r.ok || !r.body.hashed_token) throw new StaffServiceError(`Creating a reset link responded ${r.status} ${r.body.error_code ?? ""}`);
  return r.body.hashed_token;
}

/** Use up a reset token. Null if it expired, was used or was made up. Like a password, this alone never grants access. */
export async function redeemResetToken(token: string): Promise<PasswordSession | null> {
  if (!/^[0-9a-f]{40,128}$/.test(token)) return null;
  const r = await authCall("verify", "POST", { body: { type: "recovery", token_hash: token } });
  if (r.ok && r.body.access_token && r.body.user?.id) return { accessToken: r.body.access_token, userId: r.body.user.id, email: r.body.user.email ?? "" };
  if (r.status >= 400 && r.status < 500) return null;
  throw new StaffServiceError(`Reset link check responded ${r.status}`);
}

/** Change the password. Supabase itself refuses unless this session has passed the authenticator check. It also ends the person's other Supabase sessions. */
export async function setPassword(accessToken: string, password: string): Promise<"changed" | "same" | "weak"> {
  const r = await authCall("user", "PUT", { token: accessToken, body: { password } });
  if (r.ok) return "changed";
  if (r.body.error_code === "same_password") return "same";
  if (r.body.error_code === "weak_password") return "weak";
  throw new StaffServiceError(`Changing a password responded ${r.status} ${r.body.error_code ?? ""}`);
}

/** Sign someone out of the admin on every device. */
export async function endAllSessions(userId: string) {
  const svc = service();
  const r = await send(`${svc.url}/rest/v1/staff_sessions?user_id=eq.${encodeURIComponent(userId)}`, { method: "DELETE", headers: svc.headers });
  if (!r.ok) throw new StaffServiceError(`Signing out everywhere responded ${r.status}`);
}

/** End the short-lived Supabase session used while signing in; our own session takes over. */
export async function dropAuthSession(accessToken: string) {
  try {
    await authCall("logout?scope=local", "POST", { token: accessToken });
  } catch (e) {
    // The person is already signed in with us and this token is never sent to the browser again; it expires within the hour.
    console.error("[staff] could not end the temporary Supabase session", (e as Error).message);
  }
}
