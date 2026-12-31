import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CreditNoteEditor } from "@/components/accounts/CreditNoteEditor";
import { DocumentForm } from "@/components/accounts/DocumentForm";
import { PageHead } from "@/components/accounts/parts";
import { blankDocument } from "@/lib/accounts/drafts";
import { KINDS, kindFromSlug } from "@/lib/accounts/types";
import { clientChoices, getSettings } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "New document | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function NewDocumentPage({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("accounts:write");
  const kind = kindFromSlug((await params).kind);
  if (!kind) notFound();
  if (kind === "credit_note") return <CreditNoteEditor invoiceId={(await searchParams).invoice ?? ""} />;
  const [settings, clients, sp] = await Promise.all([getSettings(), clientChoices(), searchParams]);
  const client = clients.find((c) => c.id === sp.client);
  const start = blankDocument(settings);
  if (client) Object.assign(start, { currency: client.currency, ...(client.due_days !== null ? { due_days: String(client.due_days) } : {}) });
  const info = KINDS[kind];
  return (
    <>
      <PageHead title={`New ${info.one.toLowerCase()}`} back={{ href: `/admin/accounts/${info.slug}`, label: info.many }} />
      <DocumentForm kind={kind} clientId={client?.id ?? ""} start={start} clients={clients} settings={{ gst_registered: settings.gst_registered, state_code: settings.state_code, services: settings.services }} />
    </>
  );
}
