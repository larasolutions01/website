import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, Note } from "@/components/admin/ui";
import { PageHead } from "@/components/accounts/parts";
import { SendForm } from "@/components/accounts/SendForm";
import { statementEmail } from "@/lib/accounts/drafts";
import { statementFileName } from "@/lib/accounts/pdf";
import { emailFrom } from "@/lib/server/accounts/email";
import { getClient, getSavedStatement, getSettings } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Email a statement | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SendStatementPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff("accounts:write");
  const statement = await getSavedStatement((await params).id);
  const client = statement && (await getClient(statement.client_id));
  if (!statement || !client) notFound();
  const settings = await getSettings();
  const from = emailFrom();
  const period = { from: statement.from_date, to: statement.to_date };
  const back = { href: `/admin/accounts/clients/${client.id}/statement?currency=${statement.currency}`, label: "Back to the statement" };
  return (
    <>
      <PageHead title={`Email statement to ${client.name}`} back={back} />
      {from ? (
        <Card className="max-w-3xl">
          <SendForm
            id={statement.id} request={crypto.randomUUID()} from={from} replyTo={settings.email} file={statementFileName(client, period)} pdfHref={`/admin/accounts/statements/${statement.id}/pdf`} back={back}
            start={{ to: client.email ?? "", ...statementEmail(client, settings.legal_name ?? "", { ...period, closing: statement.closing, currency: statement.currency }) }}
          />
        </Card>
      ) : (
        <Note tone="warning">Email isn&apos;t set up on the website yet, so nothing can be sent from here. Save the PDF and send it from your own email for now.</Note>
      )}
    </>
  );
}
