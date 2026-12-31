"use client";

import { useActionState, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/forms/fields";
import { cancelInvite, changeRole, inviteStaff, removeStaff, resetAuthenticator, type StaffState } from "@/app/admin/staff/actions";
import { ROLE_INFO, ROLES, type Role } from "@/lib/staff/roles";
import { cn } from "@/lib/utils";

const smallButton = "min-h-9 rounded-lg border border-line-strong bg-white px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent disabled:opacity-60";
const selectClass = "min-h-9 rounded-lg border border-line-strong bg-white px-2 py-1.5 text-sm text-fg";

function Result({ state }: { state: StaffState }) {
  const [copied, setCopied] = useState(false);
  if (!state.error && !state.done) return null;
  if (state.error) {
    return (
      <p role="alert" className="mt-2 text-sm text-danger">
        {state.error}
      </p>
    );
  }
  return (
    <div role="status" className="mt-2 text-sm text-fg">
      <p>{state.done}</p>
      {state.link && (
        <div className="mt-2 rounded-xl border border-accent/25 bg-accent/[0.06] p-3">
          <code className="block break-all text-xs">{state.link}</code>
          <button
            type="button"
            className={cn(smallButton, "mt-2 inline-flex items-center gap-1.5")}
            onClick={async () => {
              await navigator.clipboard.writeText(state.link!);
              setCopied(true);
            }}
          >
            {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />} {copied ? "Copied" : "Copy link"}
          </button>
          <p className="mt-2 text-xs text-muted">Shown once. Works once, for 48 hours. Anyone with it can use it, so send it only to that person.</p>
        </div>
      )}
    </div>
  );
}

export function InviteStaffForm() {
  const [state, action, pending] = useActionState<StaffState, FormData>(inviteStaff, {});
  return (
    <form action={action}>
      <div className="grid gap-4 md:grid-cols-3">
        <Field id="name" label="Name">
          <TextInput id="name" required maxLength={100} autoComplete="off" />
        </Field>
        <Field id="email" label="Email">
          <TextInput id="email" type="email" required maxLength={200} autoComplete="off" />
        </Field>
        <Field id="role" label="Role">
          <select id="role" name="role" required defaultValue="" className="w-full rounded-xl border border-line-strong bg-white px-4 py-3 text-[0.95rem] text-fg">
            <option value="" disabled>
              Choose a role
            </option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_INFO[r].label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Button type="submit" size="sm" disabled={pending} className="mt-4">
        {pending ? "Creating link…" : "Create invite link"}
      </Button>
      <Result state={state} />
    </form>
  );
}

export function StaffRowForms({ userId, name, role, isMe }: { userId: string; name: string; role: Role; isMe: boolean }) {
  const [roleState, roleAction, savingRole] = useActionState<StaffState, FormData>(changeRole, {});
  const [resetState, resetAction, resetting] = useActionState<StaffState, FormData>(resetAuthenticator, {});
  const [removeState, removeAction, removing] = useActionState<StaffState, FormData>(removeStaff, {});
  const ask = (question: string) => (e: React.FormEvent) => {
    if (!window.confirm(question)) e.preventDefault();
  };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {/* Keyed on the saved role: React resets forms after an action, so a fresh form shows the new role. */}
        <form key={role} action={roleAction} className="flex items-center gap-2">
          <input type="hidden" name="userId" value={userId} />
          <label htmlFor={`role-${userId}`} className="sr-only">
            Role for {name}
          </label>
          <select id={`role-${userId}`} name="role" defaultValue={role} className={selectClass}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_INFO[r].label}
              </option>
            ))}
          </select>
          <button type="submit" disabled={savingRole} className={smallButton}>
            Save role
          </button>
        </form>
        <form action={resetAction} onSubmit={ask(isMe ? "Create a link to set up a new authenticator for yourself?" : `Reset the authenticator for ${name}? They'll be signed out and need the new link to get back in.`)}>
          <input type="hidden" name="userId" value={userId} />
          <button type="submit" disabled={resetting} className={smallButton}>
            Reset authenticator
          </button>
        </form>
        <form action={removeAction} onSubmit={ask(isMe ? "Remove YOUR OWN access? You'll be signed out." : `Remove ${name}? They'll lose access straight away.`)}>
          <input type="hidden" name="userId" value={userId} />
          <button type="submit" disabled={removing} className={cn(smallButton, "text-danger hover:border-danger")}>
            Remove
          </button>
        </form>
      </div>
      <Result state={roleState} />
      <Result state={resetState} />
      <Result state={removeState} />
    </div>
  );
}

export function CancelInviteForm({ inviteId, email }: { inviteId: string; email: string }) {
  const [state, action, pending] = useActionState<StaffState, FormData>(cancelInvite, {});
  return (
    <form action={action}>
      <input type="hidden" name="inviteId" value={inviteId} />
      <button type="submit" disabled={pending} className={smallButton}>
        Cancel link<span className="sr-only"> for {email}</span>
      </button>
      <Result state={state} />
    </form>
  );
}
