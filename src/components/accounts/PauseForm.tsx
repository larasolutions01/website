"use client";

import { setRecurring } from "@/app/admin/accounts/recurring/actions";
import { Result, smallButton, useAccountsForm } from "./form";

export function PauseForm({ id, active }: { id: string; active: boolean }) {
  const { state, pending, onSubmit, form } = useAccountsForm(setRecurring);
  return (
    <form ref={form} onSubmit={onSubmit}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={active ? "no" : "yes"} />
      <button type="submit" disabled={pending} className={smallButton}>
        {pending ? "Saving…" : active ? "Pause" : "Resume"}
      </button>
      <p className="mt-2 text-xs text-muted">{active ? "No more drafts until you resume it. Drafts already made stay." : "Carries on from the next date. Dates missed while paused are skipped."}</p>
      <Result state={state} />
    </form>
  );
}
