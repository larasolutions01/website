import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocumentForm } from "@/components/accounts/DocumentForm";
import { PageHead } from "@/components/accounts/parts";
import { toRaw } from "@/lib/accounts/drafts";
import { clientChoices, getClient, getRecurring, getSettings } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Edit recurring invoice | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function EditRecurringPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff("accounts:write");
  const r = await getRecurring((await params).id);
  if (!r) notFound();
  const [settings, choices, client] = await Promise.all([getSettings(), clientChoices(), getClient(r.client_id)]);
  const clients = !client || choices.some((c) => c.id === client.id) ? choices : [client, ...choices]; // archived since
  return (
    <>
      <PageHead title="Edit recurring invoice" back={{ href: `/admin/accounts/recurring/${r.id}`, label: "Back without saving" }} />
      <p className="mb-5 max-w-2xl text-sm text-body">Changes apply to the next drafts. Drafts and invoices already made stay as they are.</p>
      <DocumentForm
        kind="invoice" id={r.id} version={r.version} clientId={r.client_id} start={toRaw(r, client?.state_code ?? null)} clients={clients} schedule={{ every: r.every, start_on: r.start_on, end_on: r.end_on ?? "" }}
        settings={{ gst_registered: settings.gst_registered, state_code: settings.state_code, services: settings.services }}
      />
    </>
  );
}
