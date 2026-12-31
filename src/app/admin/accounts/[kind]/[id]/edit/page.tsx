import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CreditNoteEditor } from "@/components/accounts/CreditNoteEditor";
import { DocumentForm } from "@/components/accounts/DocumentForm";
import { PageHead } from "@/components/accounts/parts";
import { toRaw } from "@/lib/accounts/drafts";
import { docHref, KINDS, kindFromSlug } from "@/lib/accounts/types";
import { clientChoices, getClient, getDocument, getSettings } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Edit draft | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function EditDocumentPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  await requireStaff("accounts:write");
  const { kind, id } = await params;
  const doc = await getDocument(id);
  if (!doc || doc.kind !== kindFromSlug(kind)) notFound();
  if (doc.status !== "draft") redirect(docHref(doc));
  if (doc.kind === "credit_note") return <CreditNoteEditor invoiceId={doc.against_id!} draft={doc} />;
  const [settings, choices, client] = await Promise.all([getSettings(), clientChoices(), getClient(doc.client_id)]);
  const clients = !client || choices.some((c) => c.id === client.id) ? choices : [client, ...choices]; // archived since
  return (
    <>
      <PageHead title={`Edit draft ${KINDS[doc.kind].one.toLowerCase()}`} back={{ href: docHref(doc), label: "Back without saving" }} />
      <DocumentForm
        kind={doc.kind} id={doc.id} version={doc.version} clientId={doc.client_id} start={toRaw(doc, client?.state_code ?? null)}
        clients={clients} settings={{ gst_registered: settings.gst_registered, state_code: settings.state_code, services: settings.services }}
      />
    </>
  );
}
