/** Staff list, open invites and the activity log, for the owners' pages (server-only; pages check the role first). */
import { serviceSelect } from "@/lib/server/supabase-admin";
import type { Role } from "@/lib/staff/roles";

export interface StaffRow {
  user_id: string;
  email: string;
  full_name: string;
  role: Role;
  created_at: string;
  last_sign_in_at: string | null;
  factor_id: string | null;
}
export interface InviteRow {
  id: string;
  purpose: "invite" | "reset";
  email: string;
  full_name: string;
  role: Role;
  expires_at: string;
}
export interface ActivityRow {
  id: number;
  created_at: string;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  target: string | null;
  details: Record<string, string>;
  ip: string | null;
}

export const listStaff = () => serviceSelect<StaffRow>("staff_members", { select: "user_id,email,full_name,role,created_at,last_sign_in_at,factor_id", order: "created_at.asc" });

export const listOpenInvites = () =>
  serviceSelect<InviteRow>("staff_invites", { select: "id,purpose,email,full_name,role,expires_at", used_at: "is.null", cancelled_at: "is.null", expires_at: `gt.${new Date().toISOString()}`, order: "created_at.desc" });

export const ACTIVITY_PAGE = 100;
/** Newest first; `before` is the id to continue from. */
export const listActivity = (before?: number) =>
  serviceSelect<ActivityRow>("staff_activity", { select: "id,created_at,actor_name,actor_role,action,target,details,ip", order: "id.desc", limit: String(ACTIVITY_PAGE + 1), ...(before ? { id: `lt.${before}` } : {}) });

/** One log entry in plain words. */
export function describeActivity(a: Pick<ActivityRow, "action" | "target" | "details">) {
  const d = a.details ?? {};
  const via = d.via ? ` from the ${d.via}` : "";
  switch (a.action) {
    case "session.signed_in":
      return "Signed in";
    case "session.signed_out":
      return "Signed out";
    case "session.failed":
      return `Failed sign-in for ${a.target} (wrong ${d.step === "code" ? "authenticator code" : "password"})`;
    case "session.old_password":
      return "Signed in with the old shared password";
    case "staff.invited":
      return `Invited ${d.name} (${a.target}) as ${d.role}${via}`;
    case "staff.invite_cancelled":
      return `Cancelled the open link for ${a.target}`;
    case "staff.joined":
      return `Joined as ${d.role}`;
    case "staff.role_changed":
      return `Changed ${a.target} from ${d.from} to ${d.to}`;
    case "staff.removed":
      return `Removed ${d.name} (${a.target}), who was ${d.role}`;
    case "staff.authenticator_reset":
      return `Reset the authenticator for ${a.target}${via}`;
    case "staff.authenticator_set":
      return "Set up a new authenticator";
    case "settings.changed":
      return `Changed company settings: ${d.fields}`;
    case "bank.changed":
      return `Changed the bank details: ${d.fields}${d.to ? ` (account now ends ${d.to}${d.from && d.from !== d.to ? `, was ${d.from}` : ""})` : ""}`;
    case "bank.refused":
      return "Tried to change the bank details with a wrong password";
    case "client.added":
      return `Added client ${a.target}`;
    case "client.changed":
      return `Changed client ${a.target}: ${d.fields}`;
    case "client.archived":
      return `Archived client ${a.target}`;
    case "client.restored":
      return `Restored client ${a.target}`;
    case "draft.created":
      return `Started a draft ${d.kind} for ${a.target}${d.from ? ` from ${d.from}` : ""}`;
    case "draft.changed":
      return `Changed a draft ${d.kind} for ${a.target}: ${d.fields}`;
    case "draft.deleted":
      return `Deleted a draft ${d.kind} for ${a.target}`;
    case "document.issued":
      return `Issued ${d.kind} ${a.target} to ${d.client}`;
    case "document.cancelled":
      return `Cancelled ${d.kind} ${a.target}: ${d.reason}`;
    case "document.emailed":
      return `Emailed ${a.target} to ${d.to}`;
    case "document.email_failed":
      return `Tried to email ${a.target} to ${d.to}, but it failed`;
    default:
      return `${a.action}${a.target ? ` (${a.target})` : ""}`;
  }
}
