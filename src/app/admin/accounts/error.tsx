"use client";

import { Note } from "@/components/admin/ui";

export default function AccountsError({ reset }: { reset: () => void }) {
  return (
    <div className="space-y-4">
      <Note tone="warning">Accounts couldn&apos;t load just now. If this is the first time you&apos;re opening it, the database step (0005_accounts.sql) may not have been run yet. Nothing has been lost.</Note>
      <button type="button" onClick={reset} className="min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold text-fg hover:border-accent">
        Try again
      </button>
    </div>
  );
}
