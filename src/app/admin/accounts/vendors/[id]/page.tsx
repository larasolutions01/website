import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Note } from "@/components/admin/ui";
import { ArchiveVendorForm, VendorForm } from "@/components/accounts/ExpenseForms";
import { BillList } from "@/components/accounts/expense-parts";
import { Fact, PageHead, Pager, pill } from "@/components/accounts/parts";
import { countryChoices } from "@/lib/accounts/countries";
import { stateLabel } from "@/lib/accounts/gst";
import { countryName } from "@/lib/accounts/pdf";
import { getVendor, listBills } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Vendor | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function VendorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff("accounts:read");
  const { id } = await params;
  const page = Math.max(1, Math.trunc(Number((await searchParams).page)) || 1);
  const vendor = await getVendor(id);
  if (!vendor) notFound();
  const bills = await listBills({ vendor: vendor.id, page });
  const write = can(me.role, "accounts:write");
  const facts: [string, string | null][] = [
    ["Country", countryName(vendor.country)], ...(vendor.country === "IN" ? ([["State", vendor.state_code && stateLabel(vendor.state_code)], ["GSTIN", vendor.gstin]] as [string, string | null][]) : []),
    ["Contact", vendor.contact_name], ["Email", vendor.email], ["Phone", vendor.phone], ["Address", [vendor.address, [vendor.city, vendor.postal_code].filter(Boolean).join(" ")].filter(Boolean).join("\n") || null], ["Private notes", vendor.notes],
  ];
  return (
    <>
      <PageHead title={vendor.name} back={{ href: "/admin/accounts/vendors", label: "Vendors" }}>
        {write && !vendor.archived && <Link href={`/admin/accounts/expenses/new?vendor=${vendor.id}`} className={pill}>Add their bill</Link>}
      </PageHead>
      {vendor.archived && (
        <div className="mb-5">
          <Note>This vendor is archived, so they don&apos;t appear when adding expenses.</Note>
        </div>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 font-display text-xl font-semibold text-fg">Bills</h2>
          <BillList rows={bills.rows} empty="No bills from this vendor yet." />
          <Pager page={page} more={bills.more} href={(p) => `/admin/accounts/vendors/${vendor.id}?page=${p}`} />
        </section>
        <Card title="Details">
          {write ? (
            <>
              <VendorForm key={vendor.version} vendor={vendor} countries={countryChoices()} />
              <ArchiveVendorForm vendor={vendor} />
            </>
          ) : (
            <dl className="grid gap-4 sm:grid-cols-2">{facts.map(([k, v]) => <Fact key={k} label={k}>{v || "Not set"}</Fact>)}</dl>
          )}
        </Card>
      </div>
    </>
  );
}
