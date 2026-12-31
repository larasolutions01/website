import type { Metadata } from "next";
import { Card } from "@/components/admin/ui";
import { VendorForm } from "@/components/accounts/ExpenseForms";
import { PageHead } from "@/components/accounts/parts";
import { countryChoices } from "@/lib/accounts/countries";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "New vendor | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function NewVendorPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("accounts:write");
  const then = (await searchParams).then === "bill" ? "bill" : undefined;
  return (
    <>
      <PageHead title="New vendor" back={then ? { href: "/admin/accounts/expenses/new", label: "Add expense" } : { href: "/admin/accounts/vendors", label: "Vendors" }} />
      <Card className="max-w-3xl">
        <VendorForm countries={countryChoices()} then={then} />
      </Card>
    </>
  );
}
