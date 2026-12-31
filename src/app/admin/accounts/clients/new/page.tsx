import type { Metadata } from "next";
import { Card } from "@/components/admin/ui";
import { ClientForm } from "@/components/accounts/ClientForms";
import { PageHead } from "@/components/accounts/parts";
import { countryChoices } from "@/lib/accounts/countries";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "New client | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function NewClientPage() {
  await requireStaff("accounts:write");
  return (
    <>
      <PageHead title="New client" back={{ href: "/admin/accounts/clients", label: "Clients" }} />
      <Card className="max-w-3xl">
        <ClientForm countries={countryChoices()} />
      </Card>
    </>
  );
}
