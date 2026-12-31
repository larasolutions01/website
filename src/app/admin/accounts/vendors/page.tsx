import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Empty } from "@/components/accounts/expense-parts";
import { PageHead, Pager, pill } from "@/components/accounts/parts";
import { STATES } from "@/lib/accounts/gst";
import { countryName } from "@/lib/accounts/pdf";
import { listVendors } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Vendors | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function VendorsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const sp = await searchParams;
  const q = sp.q ?? "";
  const archived = sp.archived === "1";
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const { rows, more } = await listVendors({ q, archived, page });
  const base = "/admin/accounts/vendors";
  return (
    <>
      <PageHead title={archived ? "Archived vendors" : "Vendors"} back={{ href: "/admin/accounts/expenses", label: "Expenses" }}>
        {can(me.role, "accounts:write") && (
          <ButtonLink href={`${base}/new`} size="sm">
            <Plus aria-hidden className="size-4" /> New vendor
          </ButtonLink>
        )}
      </PageHead>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form action={base} role="search" className="flex min-w-0 flex-1 gap-2 sm:max-w-md">
          {archived && <input type="hidden" name="archived" value="1" />}
          <input type="search" name="q" defaultValue={q} aria-label="Search vendors by name" placeholder="Search by name" className="min-h-10 min-w-0 flex-1 rounded-full border border-line-strong bg-white px-4 text-sm text-fg" />
          <button type="submit" className={pill}>Search</button>
        </form>
        <Link href={archived ? base : `${base}?archived=1`} className={pill}>{archived ? "Current vendors" : "Archived"}</Link>
      </div>
      {rows.length === 0 ? (
        <Empty>{q ? "No vendor has that name." : archived ? "No archived vendors." : "No vendors yet."}</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
          {rows.map((v) => (
            <li key={v.id}>
              <Link href={`${base}/${v.id}`} className="grid gap-x-4 gap-y-0.5 px-4 py-3.5 hover:bg-section-tint sm:grid-cols-2 sm:items-center sm:px-5">
                <span className="truncate font-medium text-fg">{v.name}</span>
                <span className="truncate text-sm text-muted">{[v.country === "IN" ? STATES[v.state_code ?? ""] : countryName(v.country), v.gstin].filter(Boolean).join(" · ")}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} more={more} href={(p) => `${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...(archived ? { archived: "1" } : {}), page: String(p) })}`} />
    </>
  );
}
