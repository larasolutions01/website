"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ADMIN_COOKIE, SESSION_TTL_MS, adminConfigured, checkPassword, createSessionToken } from "@/lib/server/admin-auth";
import { createRateLimiter, clientIp } from "@/lib/rate-limit";
import { LEAD_STATUSES, updateLeadStatus, type LeadStatus } from "@/lib/server/leads-store";
import { requireAdmin, STAFF_COOKIE } from "@/lib/server/staff/access";
import { endSession, finishInvite, finishSignIn, PENDING_SECONDS, readInvite, STAFF_SESSION_SECONDS, startInvite, startSignIn, type Client, type InviteInfo } from "@/lib/server/staff/sign-in";
import { staffRpc } from "@/lib/server/staff/supabase";
import { homeFor, type Role } from "@/lib/staff/roles";

const loginLimiter = createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });
/** Holds only proof of the password between the two sign-in steps. Opens nothing. */
const PENDING_COOKIE = "lara_staff_pending";
const UNAVAILABLE = "We couldn't reach the sign-in service just now. Please try again in a moment.";

async function client(): Promise<Client> {
  const h = await headers();
  // Cloudflare sets cf-connecting-ip itself; x-forwarded-for can be made up by the visitor.
  return { ip: h.get("cf-connecting-ip")?.trim() || clientIp(h), userAgent: h.get("user-agent") ?? "" };
}

async function setCookie(name: string, value: string, maxAge: number) {
  (await cookies()).set(name, value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/admin", maxAge });
}
async function dropCookie(name: string) {
  (await cookies()).delete({ name, path: "/admin" });
}

async function openStaffSession(session: string, role: Role): Promise<never> {
  await setCookie(STAFF_COOKIE, session, STAFF_SESSION_SECONDS);
  await dropCookie(PENDING_COOKIE);
  await dropCookie(ADMIN_COOKIE); // the role decides from here on, not the shared password
  redirect(homeFor(role));
}

function failed(where: string, e: unknown) {
  console.error(`[staff] ${where} failed`, (e as Error).message);
  return UNAVAILABLE;
}

// ── Staff sign-in ──────────────────────────────────────────────────────────

export interface SignInState {
  step: "password" | "code";
  error?: string;
}

export async function staffSignIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  try {
    const r = await startSignIn(String(formData.get("email") ?? ""), String(formData.get("password") ?? ""), await client());
    if (!r.ok) return { step: "password", error: r.error };
    await setCookie(PENDING_COOKIE, r.pending, PENDING_SECONDS);
    return { step: "code" };
  } catch (e) {
    return { step: "password", error: failed("sign-in", e) };
  }
}

export async function staffCode(_prev: SignInState, formData: FormData): Promise<SignInState> {
  let r;
  try {
    r = await finishSignIn((await cookies()).get(PENDING_COOKIE)?.value ?? "", String(formData.get("code") ?? ""), await client());
  } catch (e) {
    return { step: "code", error: failed("code check", e) };
  }
  if (!r.ok) return { step: r.restart ? "password" : "code", error: r.error };
  return openStaffSession(r.session, r.role);
}

// ── Invite and authenticator links ─────────────────────────────────────────

export type InviteState =
  | { step: "password"; error?: string }
  | { step: "code"; factorId: string; qrSvg: string; secret: string; error?: string };

export async function inspectInvite(token: string): Promise<{ invite?: InviteInfo; error?: string }> {
  try {
    const r = await readInvite(String(token), await client());
    return r.ok ? { invite: r.invite } : { error: r.error };
  } catch (e) {
    return { error: failed("invite lookup", e) };
  }
}

export async function invitePassword(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const password = String(formData.get("password") ?? "");
  const repeat = formData.get("repeat");
  if (repeat !== null && String(repeat) !== password) return { step: "password", error: "The two passwords don't match." };
  try {
    const r = await startInvite(String(formData.get("token") ?? ""), password, await client());
    if (!r.ok) return { step: "password", error: r.error };
    await setCookie(PENDING_COOKIE, r.pending, PENDING_SECONDS);
    return { step: "code", factorId: r.factorId, qrSvg: r.qrSvg, secret: r.secret };
  } catch (e) {
    return { step: "password", error: failed("invite password", e) };
  }
}

export async function inviteCode(prev: InviteState, formData: FormData): Promise<InviteState> {
  if (prev.step !== "code") return { step: "password" };
  let r;
  try {
    r = await finishInvite(String(formData.get("token") ?? ""), (await cookies()).get(PENDING_COOKIE)?.value ?? "", prev.factorId, String(formData.get("code") ?? ""), await client());
  } catch (e) {
    return { ...prev, error: failed("invite code", e) };
  }
  if (!r.ok) return r.restart ? { step: "password", error: r.error } : { ...prev, error: r.error };
  return openStaffSession(r.session, r.role);
}

// ── The old shared password (until it's retired: remove ADMIN_PASSWORD) ─────

export interface LoginState {
  error?: string;
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (!adminConfigured()) return { error: "The shared password is switched off on this server." };
  const { ip } = await client();
  if (!loginLimiter.check(ip).allowed) return { error: "Too many attempts. Please wait 15 minutes and try again." };

  const password = String(formData.get("password") ?? "");
  if (!(await checkPassword(password))) return { error: "Incorrect password." };

  try {
    await staffRpc("staff_log", { p_actor: null, p_action: "session.old_password", p_ip: ip });
  } catch (e) {
    // The old password must keep working even before 0004_staff.sql is run, so this can't stop the sign-in.
    console.error("[staff] could not log an old-password sign-in", (e as Error).message);
  }
  await setCookie(ADMIN_COOKIE, await createSessionToken(), Math.floor(SESSION_TTL_MS / 1000));
  await dropCookie(STAFF_COOKIE);
  redirect("/admin");
}

export async function logout() {
  const session = (await cookies()).get(STAFF_COOKIE)?.value;
  await dropCookie(ADMIN_COOKIE);
  await dropCookie(PENDING_COOKIE);
  await dropCookie(STAFF_COOKIE);
  if (session) await endSession(session, (await client()).ip);
  redirect("/admin/login");
}

export async function setLeadStatus(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "") as LeadStatus;
  if (!(LEAD_STATUSES as readonly string[]).includes(status)) return;
  await updateLeadStatus(id, status);
  revalidatePath("/admin/leads");
  revalidatePath("/admin");
}
