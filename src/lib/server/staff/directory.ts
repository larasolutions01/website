/** Staff list, open invites and the activity log, for the owners' pages (server-only; pages check the role first). */
import { serviceSelect } from "@/lib/server/supabase-admin";
import { formatMoney, isCurrency } from "@/lib/accounts/money";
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
  details: Record<string, string | number>;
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
  const money = formatMoney(Number(d.amount) || 0, isCurrency(d.currency) ? d.currency : "INR");
  const via = d.via ? ` from the ${d.via}` : "";
  const kind = String(d.kind ?? "").replace("_", " ");
  switch (a.action) {
    case "session.signed_in":
      return "Signed in";
    case "session.signed_out":
      return "Signed out";
    case "session.failed":
      return `Failed sign-in for ${a.target} (wrong ${d.step === "code" ? "authenticator code" : "password"})`;
    case "session.old_password":
      return "Signed in with the old shared password";
    case "password.requested":
      return `Asked for a password reset link for ${a.target}`;
    case "password.reset":
      return "Set a new password with a reset link";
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
      return `Started a draft ${kind} for ${a.target}${d.from ? ` from ${d.from}` : ""}`;
    case "draft.changed":
      return `Changed a draft ${kind} for ${a.target}: ${d.fields}`;
    case "draft.deleted":
      return `Deleted a draft ${kind} for ${a.target}`;
    case "document.issued":
      return `Issued ${kind} ${a.target} to ${d.client}`;
    case "document.cancelled":
      return `Cancelled ${kind} ${a.target}: ${d.reason}`;
    case "payment.recorded":
      return `Recorded ${money} from ${a.target}${d.tds ? ` and ${formatMoney(Number(d.tds))} TDS` : ""}${d.invoices ? ` for ${d.invoices}` : ""}`;
    case "payment.reversed":
      return `Reversed a payment of ${money} from ${a.target}: ${d.reason}`;
    case "refund.recorded":
      return `Recorded a refund of ${money} to ${a.target}`;
    case "refund.reversed":
      return `Reversed a refund of ${money} to ${a.target}: ${d.reason}`;
    case "credit.used":
      return `Used ${money} of ${a.target}'s credit on ${d.invoices}`;
    case "credit.removed":
      return `Took ${money} of ${a.target}'s credit off ${d.invoices}`;
    case "document.emailed":
      return `Emailed ${a.target} to ${d.to}`;
    case "document.email_failed":
      return `Tried to email ${a.target} to ${d.to}, but it failed`;
    case "vendor.added":
      return `Added vendor ${a.target}`;
    case "vendor.changed":
      return `Changed vendor ${a.target}: ${d.fields}`;
    case "vendor.archived":
      return `Archived vendor ${a.target}`;
    case "vendor.restored":
      return `Restored vendor ${a.target}`;
    case "bill.added":
      return `Added an expense of ${money}: ${a.target}`;
    case "bill.changed":
      return `Changed an expense, ${a.target}: ${d.fields}`;
    case "bill.cancelled":
      return `Cancelled an expense of ${money}, ${a.target}: ${d.reason}`;
    case "bill.paid":
      return `Recorded ${money} paid for ${a.target}`;
    case "bill.payment_reversed":
      return `Reversed a payment of ${money} for ${a.target}: ${d.reason}`;
    case "bill.receipt":
      return `${d.replaced ? "Replaced" : "Added"} the receipt for ${a.target}`;
    case "recurring.added":
      return `Set up a recurring invoice of ${money} for ${a.target}, every ${d.every}`;
    case "recurring.changed":
      return `Changed the recurring invoice for ${a.target}: ${d.fields}`;
    case "recurring.paused":
      return d.via === "timer" ? `The recurring invoice for ${a.target} paused by itself, because the client is archived` : `Paused the recurring invoice for ${a.target}`;
    case "recurring.resumed":
      return `Resumed the recurring invoice for ${a.target}`;
    default:
      return `${a.action}${a.target ? ` (${a.target})` : ""}`;
  }
}
