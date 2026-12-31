import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { PageHead, Pager, pill } from "@/components/accounts/parts";
import { STATES } from "@/lib/accounts/gst";
import { countryName } from "@/lib/accounts/pdf";
import { listClients } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Clients | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ClientsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const sp = await searchParams;
  const q = sp.q ?? "";
  const archived = sp.archived === "1";
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const { rows, more } = await listClients({ q, archived, page });
  const href = (p: number) => `/admin/accounts/clients?${new URLSearchParams({ ...(q ? { q } : {}), ...(archived ? { archived: "1" } : {}), page: String(p) })}`;
  return (
    <>
      <PageHead title={archived ? "Archived clients" : "Clients"}>
        {can(me.role, "accounts:write") && (
          <ButtonLink href="/admin/accounts/clients/new" size="sm">
            <Plus aria-hidden className="size-4" /> New client
          </ButtonLink>
        )}
      </PageHead>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form action="/admin/accounts/clients" role="search" className="flex min-w-0 flex-1 gap-2 sm:max-w-md">
          {archived && <input type="hidden" name="archived" value="1" />}
          <input type="search" name="q" defaultValue={q} aria-label="Search clients by name" placeholder="Search by name" className="min-h-10 min-w-0 flex-1 rounded-full border border-line-strong bg-white px-4 text-sm text-fg" />
          <button type="submit" className={pill}>Search</button>
        </form>
        <Link href={archived ? "/admin/accounts/clients" : "/admin/accounts/clients?archived=1"} className={pill}>{archived ? "Current clients" : "Archived"}</Link>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong bg-white p-8 text-center text-body">{q ? "No client has that name." : archived ? "No archived clients." : "No clients yet."}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/admin/accounts/clients/${c.id}`} className="grid gap-x-4 gap-y-0.5 px-4 py-3.5 hover:bg-section-tint sm:grid-cols-3 sm:items-center sm:px-5">
                <span className="truncate font-medium text-fg">{c.name}</span>
                <span className="truncate text-sm text-body">{c.contact_name ?? c.email ?? ""}</span>
                <span className="truncate text-sm text-muted">
                  {c.country === "IN" ? STATES[c.state_code ?? ""] : countryName(c.country)}
                  {c.gstin && ` · ${c.gstin}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} more={more} href={href} />
    </>
  );
}
