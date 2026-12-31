import type { Metadata } from "next";
import { DocumentForm } from "@/components/accounts/DocumentForm";
import { PageHead } from "@/components/accounts/parts";
import { blankDocument, toRaw } from "@/lib/accounts/drafts";
import { clientChoices, getClient, getDocument, getSettings } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "New recurring invoice | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** ?invoice= starts from an invoice's client and lines. */
export default async function NewRecurringPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("accounts:write");
  const [settings, clients, invoice] = await Promise.all([getSettings(), clientChoices(), getDocument((await searchParams).invoice ?? "")]);
  const client = invoice?.kind === "invoice" ? await getClient(invoice.client_id) : null;
  const start = invoice && client && !client.archived ? toRaw(invoice, client.state_code) : blankDocument(settings);
  return (
    <>
      <PageHead title="New recurring invoice" back={{ href: "/admin/accounts/recurring", label: "Recurring invoices" }} />
      <DocumentForm
        kind="invoice" clientId={client && !client.archived ? client.id : ""} start={start} clients={clients} schedule={{ every: "", start_on: "", end_on: "" }}
        settings={{ gst_registered: settings.gst_registered, state_code: settings.state_code, services: settings.services }}
      />
    </>
  );
}
