/**
 * Signing in, accepting invites and resetting a forgotten password. Each takes
 * two proofs: the password (or the emailed link), then the authenticator code. Nothing here touches cookies; src/app/admin/actions.ts does.
 *
 * Between the steps the browser holds a short-lived "pending" token that proves
 * only the first of them. It opens nothing. A session exists only after the code.
 */
import type { Role } from "@/lib/staff/roles";
import { isRole } from "@/lib/staff/roles";
import { site } from "@/content/site";
import { sendMail } from "@/lib/server/accounts/email";
import { serviceSelect } from "@/lib/server/supabase-admin";
import { checkCode, checkEmailPassword, createLogin, createResetToken, dropAuthSession, endAllSessions, enrolAuthenticator, hashToken, newToken, pendingUser, setPassword, staffRpc, StaffRuleError, StaffServiceError, redeemResetToken, type PasswordSession } from "./supabase";

export const STAFF_SESSION_SECONDS = 8 * 60 * 60;
export const PENDING_SECONDS = 10 * 60;
export const MIN_PASSWORD = 12;

export interface Client {
  ip: string;
  userAgent: string;
}
type Failed = { ok: false; error: string; restart?: boolean };
type SignedIn = { ok: true; session: string; role: Role };

const WINDOW = 15 * 60;
const TOO_MANY: Failed = { ok: false, error: "Too many attempts. Please wait 15 minutes and try again." };
const EXPIRED: Failed = { ok: false, error: "That took too long. Please start again.", restart: true };
const WRONG_CODE: Failed = { ok: false, error: "That code isn't right. Check your authenticator app and enter the newest code." };
const BAD_LINK: Failed = { ok: false, error: "This link has expired, was cancelled or has already been used. Ask an owner for a new one." };

const attempt = (key: string, limit: number) => staffRpc<boolean>("staff_attempt", { p_key: key, p_limit: limit, p_window_seconds: WINDOW });
const clearAttempts = (key: string) => staffRpc("staff_clear_attempts", { p_key: key });
const isCode = (code: string) => /^\d{6}$/.test(code);

async function member(userId: string) {
  const [row] = await serviceSelect<{ email: string; role: string; factor_id: string | null }>("staff_members", { select: "email,role,factor_id", user_id: `eq.${userId}` });
  return row && isRole(row.role) ? { email: row.email, role: row.role, factorId: row.factor_id } : null;
}

async function startSession(userId: string, client: Client) {
  const session = newToken();
  await staffRpc("staff_start_session", { p_user: userId, p_token_hash: await hashToken(session), p_ttl_seconds: STAFF_SESSION_SECONDS, p_ip: client.ip, p_user_agent: client.userAgent });
  return session;
}

export const endSession = async (session: string, ip: string) => staffRpc("staff_end_session", { p_token_hash: await hashToken(session), p_ip: ip });

/** Step 1: email and password. */
export async function startSignIn(emailInput: string, password: string, client: Client): Promise<{ ok: true; pending: string } | Failed> {
  const email = emailInput.trim().toLowerCase();
  if (!email || !password) return { ok: false, error: "Enter your email and password." };
  // Per person and place, so a stranger's guesses don't lock the real person out; then wider caps.
  const mine = `password:${email.slice(0, 200)}:${client.ip}`;
  if (!(await attempt(`ip:${client.ip}`, 30)) || !(await attempt(mine, 5)) || !(await attempt(`password:${email.slice(0, 200)}`, 50))) return TOO_MANY;

  const auth = await checkEmailPassword(email, password);
  const staff = auth && (await member(auth.userId));
  if (!auth || !staff) {
    if (auth) await dropAuthSession(auth.accessToken); // right password, but not staff (for example an AI Lab member)
    await logFailure(email, "password", client.ip);
    return { ok: false, error: "That email and password don't match a staff login." };
  }
  if (!staff.factorId) {
    await dropAuthSession(auth.accessToken);
    return { ok: false, error: "Your authenticator was reset. Open the set-up link an owner sent you to finish." };
  }
  await clearAttempts(mine);
  return { ok: true, pending: auth.accessToken };
}

/** Step 2: the authenticator code. Only the authenticator linked to this staff login counts. */
export async function finishSignIn(pending: string, codeInput: string, client: Client): Promise<SignedIn | Failed> {
  const code = codeInput.replace(/\s/g, "");
  if (!isCode(code)) return { ok: false, error: "Enter the 6-digit code from your authenticator app." };
  const user = pending ? await pendingUser(pending) : null;
  if (!user) return EXPIRED;
  const staff = await member(user.userId);
  if (!staff?.factorId) return EXPIRED;
  if (!(await attempt(`code:${user.userId}`, 5))) return TOO_MANY;
  const checked = await checkCode(pending, staff.factorId, code);
  if (!checked || checked.userId !== user.userId) {
    await logFailure(staff.email, "code", client.ip);
    return WRONG_CODE;
  }
  let session: string;
  try {
    session = await startSession(user.userId, client);
  } catch (e) {
    if (e instanceof StaffRuleError) return EXPIRED; // removed or reset between the two steps
    throw e;
  }
  await clearAttempts(`code:${user.userId}`);
  await dropAuthSession(checked.accessToken);
  return { ok: true, session, role: staff.role };
}

/** Log failures for real staff logins only, so mistyped or made-up emails aren't stored. */
async function logFailure(email: string, step: "password" | "code", ip: string) {
  const [row] = await serviceSelect<{ email: string }>("staff_members", { select: "email", email: `eq.${email}` });
  if (row) await staffRpc("staff_log", { p_actor: null, p_action: "session.failed", p_target: email, p_details: { step }, p_ip: ip });
}

/** Ask for the signed-in person's password again, before a sensitive change. */
export async function confirmPassword(staff: { userId: string; email: string }, password: string, ip: string): Promise<{ ok: true } | Failed> {
  if (!password) return { ok: false, error: "Enter your password." };
  const key = `confirm:${staff.userId}`;
  if (!(await attempt(key, 5))) return TOO_MANY;
  const auth = await checkEmailPassword(staff.email, password);
  if (auth) await dropAuthSession(auth.accessToken);
  if (auth?.userId !== staff.userId) {
    await staffRpc("staff_log", { p_actor: staff.userId, p_action: "bank.refused", p_target: staff.email, p_ip: ip });
    return { ok: false, error: "That isn't your password. Nothing was changed." };
  }
  await clearAttempts(key);
  return { ok: true };
}

// ── Invites and authenticator resets ───────────────────────────────────────

export interface InviteInfo {
  purpose: "invite" | "reset";
  email: string;
  name: string;
  role: Role;
}
interface InviteRow {
  purpose: "invite" | "reset";
  email: string;
  full_name: string;
  role: Role;
  user_id: string | null;
}

async function findInvite(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const [row] = await staffRpc<InviteRow[]>("staff_invite_lookup", { p_token_hash: await hashToken(token) });
  return row ?? null;
}

export async function readInvite(token: string, client: Client): Promise<{ ok: true; invite: InviteInfo } | Failed> {
  if (!(await attempt(`ip:${client.ip}`, 30))) return TOO_MANY;
  const row = await findInvite(token);
  return row ? { ok: true, invite: { purpose: row.purpose, email: row.email, name: row.full_name, role: row.role } } : BAD_LINK;
}

/** Step 1 of a link: choose (or enter) the password, then get an authenticator to scan. */
export async function startInvite(token: string, password: string, client: Client): Promise<{ ok: true; pending: string; factorId: string; qrSvg: string; secret: string } | Failed> {
  const row = await findInvite(token);
  if (!row) return BAD_LINK;
  const key = `invite:${await hashToken(token)}`;
  if (!(await attempt(key, 10))) return TOO_MANY;

  let isNew = false;
  if (row.purpose === "invite") {
    // An email that already has a login (an AI Lab account, or a first try at this link) must prove its own password instead.
    if (password.length >= MIN_PASSWORD) {
      const made = await createLogin(row.email, password);
      if (made === "weak") return { ok: false, error: "That password is too easy to guess. Please choose another." };
      isNew = made === "created";
    }
  }
  const auth = await checkEmailPassword(row.email, password);
  if (!auth) {
    if (row.purpose === "reset") return { ok: false, error: "That isn't your current password." };
    return password.length < MIN_PASSWORD
      ? { ok: false, error: `Use at least ${MIN_PASSWORD} characters.` }
      : { ok: false, error: "This email already has a LARA login. Enter that password, or reset it from the AI Lab sign-in page first." };
  }
  if (row.purpose === "reset" && row.user_id !== auth.userId) return BAD_LINK;
  if (!isNew && row.purpose === "invite" && password.length < MIN_PASSWORD) {
    await dropAuthSession(auth.accessToken);
    return { ok: false, error: `Your current password is shorter than ${MIN_PASSWORD} characters. Change it on your AI Lab account page, then open this link again.` };
  }
  const factor = await enrolAuthenticator(auth satisfies PasswordSession);
  return { ok: true, pending: auth.accessToken, ...factor };
}

/** Step 2 of a link: the first code from the new authenticator. Signs the person in. */
export async function finishInvite(token: string, pending: string, factorId: string, codeInput: string, client: Client): Promise<SignedIn | Failed> {
  const code = codeInput.replace(/\s/g, "");
  if (!isCode(code)) return { ok: false, error: "Enter the 6-digit code from your authenticator app." };
  if (!pending || !/^[0-9a-f-]{36}$/.test(factorId)) return EXPIRED;
  const row = await findInvite(token);
  if (!row) return BAD_LINK;
  if (!(await attempt(`invite-code:${await hashToken(token)}`, 10))) return TOO_MANY;
  if (!(await pendingUser(pending))) return EXPIRED;
  const checked = await checkCode(pending, factorId, code);
  if (!checked) return WRONG_CODE;
  try {
    await staffRpc("staff_accept_invite", { p_token_hash: await hashToken(token), p_user: checked.userId, p_email: checked.email, p_factor: factorId, p_ip: client.ip });
  } catch (e) {
    if (e instanceof StaffRuleError) return BAD_LINK;
    throw e;
  }
  const session = await startSession(checked.userId, client);
  await dropAuthSession(checked.accessToken);
  return { ok: true, session, role: row.role };
}

// ── Forgotten password ─────────────────────────────────────────────────────

const BAD_RESET: Failed = { ok: false, error: "This link has expired or has already been used. Ask for a new one.", restart: true };

/** Email a reset link, if this is a staff login. The answer is the same either way, so it gives nothing away. */
export async function requestPasswordReset(emailInput: string, client: Client): Promise<{ ok: true } | Failed> {
  const email = emailInput.trim().toLowerCase();
  if (!email) return { ok: false, error: "Enter your email." };
  if (!(await attempt(`ip:${client.ip}`, 30))) return TOO_MANY;
  const [staff] = await serviceSelect<{ email: string; full_name: string }>("staff_members", { select: "email,full_name", email: `eq.${email}` });
  if (!staff || !(await attempt(`forgot:${staff.email}`, 3))) return { ok: true };
  const token = await createResetToken(staff.email);
  const sent = await sendMail({
    request: crypto.randomUUID(),
    to: staff.email,
    subject: "Reset your LARA Admin password",
    // The secret is after the #, so it never reaches server logs or analytics.
    body: [
      `Hello ${staff.full_name},`,
      "Someone asked to reset the password for your LARA Admin login. To choose a new one, open this link:",
      `${site.url}/admin/reset-password#${token}`,
      "You'll also need the 6-digit code from your authenticator app. The link works once and expires after about an hour.",
      "If this wasn't you, ignore this email. Your password stays the same.",
    ].join("\n\n"),
  });
  if (!sent.ok) throw new StaffServiceError(`Reset email: ${sent.error}`);
  await staffRpc("staff_log", { p_actor: null, p_action: "password.requested", p_target: staff.email, p_ip: client.ip });
  return { ok: true };
}

/**
 * Choose a new password, with the emailed link and the authenticator code. The link
 * is used up on the first try, so a failure hands back `pending` for the next one.
 */
export async function finishPasswordReset(token: string, pendingBefore: string, password: string, codeInput: string, client: Client): Promise<SignedIn | (Failed & { pending?: string })> {
  const code = codeInput.replace(/\s/g, "");
  if (password.length < MIN_PASSWORD) return { ok: false, error: `Use at least ${MIN_PASSWORD} characters.` };
  if (!isCode(code)) return { ok: false, error: "Enter the 6-digit code from your authenticator app." };
  if (!(await attempt(`ip:${client.ip}`, 30))) return TOO_MANY;

  const opened = await redeemResetToken(token);
  const pending = opened?.accessToken ?? pendingBefore;
  const user = opened ?? (pending ? await pendingUser(pending) : null);
  const staff = user && (await member(user.userId));
  if (!staff) {
    if (opened) await dropAuthSession(opened.accessToken);
    return BAD_RESET;
  }
  if (!staff.factorId) return { ok: false, error: "Your authenticator was reset, so your password can't be changed here. Ask an owner for help." };
  if (!(await attempt(`code:${user.userId}`, 5))) return { ...TOO_MANY, pending };
  const checked = await checkCode(pending, staff.factorId, code);
  if (!checked || checked.userId !== user.userId) {
    await logFailure(staff.email, "code", client.ip);
    return { ...WRONG_CODE, pending };
  }

  await endAllSessions(user.userId); // first, so a failure here can't leave an old session open beside a new password
  const result = await setPassword(checked.accessToken, password);
  if (result !== "changed")
    return { ok: false, error: result === "same" ? "That's your current password. Choose a different one, or go back and sign in with it." : "That password is too easy to guess. Please choose another.", pending: checked.accessToken };
  await staffRpc("staff_log", { p_actor: user.userId, p_action: "password.reset", p_ip: client.ip });
  const session = await startSession(user.userId, client);
  await clearAttempts(`code:${user.userId}`);
  await dropAuthSession(checked.accessToken);
  return { ok: true, session, role: staff.role };
}

/** Is this login staff? Used before an AI Lab account is deleted. */
export async function isStaffLogin(userId: string) {
  try {
    return (await member(userId)) !== null;
  } catch (e) {
    if (/responded 404/.test((e as Error).message)) return false; // 0004_staff.sql hasn't been run, so nobody is staff yet
    throw e;
  }
}
