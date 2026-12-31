import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { Card, Note } from "@/components/admin/ui";
import { PauseForm } from "@/components/accounts/PauseForm";
import { Fact, PageHead, pill } from "@/components/accounts/parts";
import { EVERY } from "@/lib/accounts/expenses";
import { formatAmount, formatMoney } from "@/lib/accounts/money";
import { docHref, fmtDate } from "@/lib/accounts/types";
import { getRecurring, madeFrom } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Recurring invoice | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function RecurringInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff("accounts:read");
  const r = await getRecurring((await params).id);
  if (!r) notFound();
  const made = await madeFrom(r.id);
  const write = can(me.role, "accounts:write");
  const finished = !r.next_on;
  return (
    <>
      <PageHead title={r.client.name} back={{ href: "/admin/accounts/recurring", label: "Recurring invoices" }}>
        <span className="rounded-full bg-section-tint px-2.5 py-0.5 text-xs font-semibold text-body">{finished ? "Finished" : r.active ? "Running" : "Paused"}</span>
      </PageHead>
      {r.problem && (
        <div className="mb-5">
          <Note tone="warning">{r.problem}</Note>
        </div>
      )}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="How often">{EVERY[r.every]}</Fact>
            <Fact label="Next draft">{finished ? "None left" : r.active ? fmtDate(r.next_on) : "Paused"}</Fact>
            <Fact label="First and last">{`${fmtDate(r.start_on)} to ${r.end_on ? fmtDate(r.end_on) : "no end date"}`}</Fact>
            <Fact label="Client"><Link href={`/admin/accounts/clients/${r.client_id}`} className="text-accent hover:underline">{r.client.name}</Link></Fact>
            <Fact label="Payment due in">{r.due_days} days</Fact>
            {r.reference && <Fact label="Reference">{r.reference}</Fact>}
          </dl>
          <ol className="mt-5 divide-y divide-line border-y border-line text-sm">
            {r.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-4 py-3">
                <span className="min-w-0 whitespace-pre-line break-words text-fg">{l.description}</span>
                <span className="tabular-nums text-fg">{formatAmount(l.taxable, r.currency)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-right font-display text-lg font-semibold tabular-nums text-fg">{formatMoney(r.total, r.currency)}</p>
          {r.tax_mode !== "none" && <p className="text-right text-sm text-muted">With GST. It&apos;s worked out again when each draft is issued.</p>}
          {write && (
            <Link href={`/admin/accounts/recurring/${r.id}/edit`} className={`${pill} mt-4`}>
              <Pencil aria-hidden className="size-4" /> Edit
            </Link>
          )}
        </Card>
        <div className="space-y-6">
          {write && !finished && (
            <Card>
              <PauseForm key={String(r.active)} id={r.id} active={r.active} />
            </Card>
          )}
          <Card title="Made so far">
            {made.length === 0 ? (
              <p className="text-sm text-body">None yet.</p>
            ) : (
              <ul className="space-y-2.5 text-sm">
                {made.map((d) => (
                  <li key={d.id} className="flex justify-between gap-3">
                    <Link href={docHref(d)} className="text-accent hover:underline">{d.number ?? "Draft"}</Link>
                    <span className="text-muted">{d.status === "cancelled" ? "Cancelled" : fmtDate(d.recurring_on)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
