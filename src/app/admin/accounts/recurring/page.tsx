import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Note } from "@/components/admin/ui";
import { fmtIst } from "@/components/admin/format";
import { ButtonLink } from "@/components/ui/Button";
import { Empty } from "@/components/accounts/expense-parts";
import { PageHead } from "@/components/accounts/parts";
import { EVERY } from "@/lib/accounts/expenses";
import { formatMoney } from "@/lib/accounts/money";
import { fmtDate } from "@/lib/accounts/types";
import { getTimer, listRecurring } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Recurring invoices | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** It runs every six hours, so a gap longer than this means it has stopped. */
const LATE = 13 * 3600_000;
const isLate = (ranAt: string) => Date.now() - Date.parse(ranAt) > LATE;

export default async function RecurringPage() {
  const me = await requireStaff("accounts:read");
  const [rows, timer] = await Promise.all([listRecurring(), getTimer()]);
  const stopped = !timer.scheduled || (timer.ran_at !== null && isLate(timer.ran_at));
  return (
    <>
      <PageHead title="Recurring invoices">
        {can(me.role, "accounts:write") && (
          <ButtonLink href="/admin/accounts/recurring/new" size="sm">
            <Plus aria-hidden className="size-4" /> New recurring invoice
          </ButtonLink>
        )}
      </PageHead>
      <p className="mb-5 max-w-2xl text-sm text-body">Each one makes a draft invoice on its dates, just after midnight in India. Nothing is issued or sent until a person does it.</p>
      {stopped && (
        <div className="mb-5">
          <Note tone="warning">The timer that makes the drafts {timer.scheduled ? `last ran on ${fmtIst(timer.ran_at!)} and seems to have stopped` : "isn't switched on"}. Run 0007_expenses.sql again in Supabase. No dates are lost: missed drafts are made on the next run.</Note>
        </div>
      )}
      {rows.length === 0 ? (
        <Empty>No recurring invoices yet. You can also start one from an invoice, with “Repeat this invoice”.</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/accounts/recurring/${r.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 px-4 py-3.5 hover:bg-section-tint sm:px-5">
                <span className="truncate font-medium text-fg">{r.client.name}</span>
                <span className="text-right font-semibold tabular-nums text-fg">{formatMoney(r.total, r.currency)}</span>
                <span className="text-sm text-muted">{EVERY[r.every]} · {r.lines[0]?.description}</span>
                <span className="text-right text-sm text-muted">{!r.next_on ? "Finished" : r.active ? `Next ${fmtDate(r.next_on)}` : "Paused"}</span>
                {r.problem && <span className="col-span-2 text-sm text-[#a8232a]">{r.problem}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {timer.ran_at && !stopped && <p className="mt-4 text-xs text-muted">Last checked {fmtIst(timer.ran_at)}.</p>}
    </>
  );
}
