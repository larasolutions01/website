import type { Metadata } from "next";
import { UserCog } from "lucide-react";
import { Card, Note } from "@/components/admin/ui";
import { CancelInviteForm, InviteStaffForm, StaffRowForms } from "@/components/admin/StaffForms";
import { fmtIst } from "@/components/admin/format";
import { requireStaff } from "@/lib/server/staff/access";
import { listOpenInvites, listStaff } from "@/lib/server/staff/directory";
import { ROLE_INFO, ROLES } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Staff | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function StaffPage() {
  const me = await requireStaff("staff");
  const [staff, invites] = await Promise.all([listStaff(), listOpenInvites()]);
  const owners = staff.filter((s) => s.role === "owner").length;

  return (
    <>
      <h1 className="flex items-center gap-3 font-display text-3xl font-semibold text-fg">
        <UserCog aria-hidden className="size-7 text-accent" /> Staff
      </h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">Who can sign in to the admin area, and what they can open. Give each person their own login, so the activity log shows who did what.</p>

      {owners === 1 && (
        <div className="mt-5">
          <Note tone="warning">There is only one owner. If that phone is lost, access has to be recovered through Supabase. A second owner avoids that.</Note>
        </div>
      )}

      <Card title="People with access" className="mt-6">
        <ul className="divide-y divide-line">
          {staff.map((s) => (
            <li key={s.user_id} className="grid gap-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
              <div className="min-w-0">
                <p className="font-medium text-fg">
                  {s.full_name} {s.user_id === me.userId && <span className="text-sm font-normal text-muted">(you)</span>}
                </p>
                <p className="break-all text-sm text-body">{s.email}</p>
                <p className="mt-1 text-xs text-muted">
                  {ROLE_INFO[s.role].label} · {s.last_sign_in_at ? `last signed in ${fmtIst(s.last_sign_in_at)}` : "not signed in yet"}
                  {!s.factor_id && " · waiting for a new authenticator"}
                </p>
              </div>
              <StaffRowForms userId={s.user_id} name={s.full_name} role={s.role} isMe={s.user_id === me.userId} />
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Invite someone" subtitle="They choose a password and set up an authenticator app from the link." className="mt-4">
        <InviteStaffForm />
        <dl className="mt-6 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {ROLES.map((r) => (
            <div key={r}>
              <dt className="inline font-semibold text-fg">{ROLE_INFO[r].label}: </dt>
              <dd className="inline text-body">{ROLE_INFO[r].description}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {invites.length > 0 && (
        <Card title="Links waiting to be used" className="mt-4">
          <ul className="divide-y divide-line">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-fg">{i.full_name}</p>
                  <p className="break-all text-body">{i.email}</p>
                  <p className="text-xs text-muted">
                    {i.purpose === "reset" ? "New authenticator" : `Invite as ${ROLE_INFO[i.role].label}`} · expires {fmtIst(i.expires_at)}
                  </p>
                </div>
                <CancelInviteForm inviteId={i.id} email={i.email} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
