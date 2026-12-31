import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Card, Note } from "@/components/admin/ui";
import { PageHead } from "@/components/accounts/parts";
import { SendForm } from "@/components/accounts/SendForm";
import { emailDraft } from "@/lib/accounts/drafts";
import { pdfFileName } from "@/lib/accounts/pdf";
import { docHref, kindFromSlug } from "@/lib/accounts/types";
import { emailFrom } from "@/lib/server/accounts/email";
import { getClient, getDocRow, getDocument } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Email a document | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SendPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  await requireStaff("accounts:write");
  const { kind, id } = await params;
  const doc = await getDocument(id);
  if (!doc || doc.kind !== kindFromSlug(kind)) notFound();
  if (doc.status !== "issued" || !doc.pdf_path) redirect(docHref(doc));
  const [client, row] = await Promise.all([getClient(doc.client_id), doc.kind === "invoice" ? getDocRow(doc.id) : null]); // their email as it is now, not on the day of issue
  const from = emailFrom();
  return (
    <>
      <PageHead title={`Email ${doc.number}`} back={{ href: docHref(doc), label: "Back to the document" }} />
      {from ? (
        <Card className="max-w-3xl">
          <SendForm id={doc.id} request={crypto.randomUUID()} from={from} replyTo={doc.company_snapshot?.email ?? null} file={pdfFileName(doc)} pdfHref={docHref(doc, "/pdf")} back={{ href: docHref(doc), label: "Back to the document" }} start={{ to: client?.email ?? "", ...emailDraft(doc, row?.balance) }} />
        </Card>
      ) : (
        <Note tone="warning">Email isn&apos;t set up on the website yet, so nothing can be sent from here. Download the PDF and send it from your own email for now.</Note>
      )}
    </>
  );
}
