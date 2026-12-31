"use server";

import { revalidatePath } from "next/cache";
import { site } from "@/content/site";
import { requireStaff } from "@/lib/server/staff/access";
import { hashToken, newToken, staffRpc, StaffRuleError } from "@/lib/server/staff/supabase";
import { isRole, ROLE_INFO } from "@/lib/staff/roles";

export interface StaffState {
  error?: string;
  done?: string;
  /** A one-time link, shown once. Only its hash is stored. */
  link?: string;
}

const RULES: Record<string, string> = {
  LAST_OWNER: "There must always be at least one owner. Make someone else an owner first.",
  NOT_OWNER: "Only an owner can do this.",
  NOT_STAFF: "That person no longer has a staff login.",
  ALREADY_STAFF: "That person already has a staff login. Change their role in the list instead.",
  INVITE_INVALID: "That link was already used or cancelled.",
};
const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function run(work: () => Promise<StaffState>): Promise<StaffState> {
  try {
    const state = await work();
    revalidatePath("/admin/staff");
    return state;
  } catch (e) {
    if (e instanceof StaffRuleError) return { error: RULES[e.code] ?? "That change isn't allowed." };
    console.error("[staff] change failed", (e as Error).message);
    return { error: "That didn't save. Please try again in a moment." };
  }
}

const linkFor = (token: string) => `${site.url}/admin/invite#${token}`;

export async function inviteStaff(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const me = await requireStaff("staff");
  const email = text(formData, "email").toLowerCase();
  const name = text(formData, "name");
  const role = text(formData, "role");
  if (name.length < 2 || name.length > 100) return { error: "Enter the person's name." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return { error: "Enter a valid email address." };
  if (!isRole(role)) return { error: "Choose a role." };
  return run(async () => {
    const token = newToken();
    await staffRpc("staff_create_invite", { p_actor: me.userId, p_token_hash: await hashToken(token), p_email: email, p_name: name, p_role: role });
    return { done: `Invite ready for ${name} (${ROLE_INFO[role].label}). Send them this link yourself.`, link: linkFor(token) };
  });
}

export async function resetAuthenticator(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const me = await requireStaff("staff");
  const userId = text(formData, "userId");
  if (!isId(userId)) return { error: RULES.NOT_STAFF };
  return run(async () => {
    const token = newToken();
    await staffRpc("staff_create_reset", { p_actor: me.userId, p_user: userId, p_token_hash: await hashToken(token) });
    return {
      done: userId === me.userId ? "Open this link to set up your new authenticator. Your current one works until you do." : "They've been signed out. Send them this link to set up a new authenticator.",
      link: linkFor(token),
    };
  });
}

export async function changeRole(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const me = await requireStaff("staff");
  const userId = text(formData, "userId");
  const role = text(formData, "role");
  if (!isId(userId) || !isRole(role)) return { error: "Choose a role." };
  return run(async () => {
    await staffRpc("staff_set_role", { p_actor: me.userId, p_user: userId, p_role: role });
    return { done: `Role is now ${ROLE_INFO[role].label}.` };
  });
}

export async function removeStaff(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const me = await requireStaff("staff");
  const userId = text(formData, "userId");
  if (!isId(userId)) return { error: RULES.NOT_STAFF };
  return run(async () => {
    await staffRpc("staff_remove", { p_actor: me.userId, p_user: userId });
    return { done: "Removed. They've been signed out." };
  });
}

export async function cancelInvite(_prev: StaffState, formData: FormData): Promise<StaffState> {
  const me = await requireStaff("staff");
  const inviteId = text(formData, "inviteId");
  if (!isId(inviteId)) return { error: RULES.INVITE_INVALID };
  return run(async () => {
    await staffRpc("staff_cancel_invite", { p_actor: me.userId, p_invite: inviteId });
    return { done: "Link cancelled." };
  });
}
