/**
 * The one place that decides who may open what in /admin. Every admin page,
 * export, file and action calls one of these first.
 *
 *  - requireStaff / staffForRoute: a staff login (email, password and
 *    authenticator code) whose role allows it. The session and role are read
 *    from the database on every request, so removing someone works at once.
 *    The old shared password and AI Lab sign-ins never count here.
 *  - requireAdmin / adminForRoute: Insights, Leads and Members. An Owner or
 *    Admin login, or (until it's retired) the old shared password.
 */
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, verifySessionToken } from "@/lib/server/admin-auth";
import { can, homeFor, isRole, type Permission, type Role } from "@/lib/staff/roles";
import { hashToken, staffRpc } from "./supabase";

export const STAFF_COOKIE = "lara_staff";

export interface Staff {
  userId: string;
  email: string;
  name: string;
  role: Role;
}

/** The signed-in staff member, or null. Looked up once per request. */
export const getStaff = cache(async (): Promise<Staff | null> => {
  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const [row] = await staffRpc<{ user_id: string; email: string; full_name: string; role: string }[]>("staff_session_lookup", { p_token_hash: await hashToken(token) });
  return row && isRole(row.role) ? { userId: row.user_id, email: row.email, name: row.full_name, role: row.role } : null;
});

/** For pages and actions: the staff member, or a redirect away. */
export async function requireStaff(permission: Permission): Promise<Staff> {
  const staff = await getStaff();
  if (!staff) redirect("/admin/login");
  if (!can(staff.role, permission)) redirect(homeFor(staff.role));
  return staff;
}

/** For exports and files: the staff member, or the refusal to return. */
export async function staffForRoute(permission: Permission): Promise<Staff | Response> {
  const staff = await getStaff();
  if (!staff) return refuse(401);
  return can(staff.role, permission) ? staff : refuse(403);
}

const refuse = (status: 401 | 403) => new Response(status === 401 ? "Please sign in" : "Your login doesn't include this", { status, headers: { "Cache-Control": "no-store" } });

export type AdminAccess = { via: "staff"; staff: Staff } | { via: "old-password" } | null;

/** Who is looking at /admin. A staff login always decides by its role, even if the old password was used too. */
export async function adminAccess(): Promise<AdminAccess> {
  const staff = await getStaff();
  if (staff) return { via: "staff", staff };
  return (await verifySessionToken((await cookies()).get(ADMIN_COOKIE)?.value)) ? { via: "old-password" } : null;
}

/** Insights, Leads and Members: pages and actions. */
export async function requireAdmin() {
  const access = await adminAccess();
  if (!access) redirect("/admin/login");
  if (access.via === "staff" && !can(access.staff.role, "insights")) redirect(homeFor(access.staff.role));
}

/** Insights, Leads and Members: exports. Null means go ahead. */
export async function adminForRoute(): Promise<Response | null> {
  const access = await adminAccess();
  if (!access) return refuse(401);
  return access.via === "staff" && !can(access.staff.role, "insights") ? refuse(403) : null;
}
