import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mail, Pencil, Repeat } from "lucide-react";
import { Card, Note } from "@/components/admin/ui";
import { fmtIst } from "@/components/admin/format";
import { CancelForm, ConvertForm, DeleteDraftForm, IssueForm, PdfPanel } from "@/components/accounts/DocumentActions";
import { CreditUse, InvoiceMoney } from "@/components/accounts/InvoiceMoney";
import { DocView, PageHead, pill, StatusPill } from "@/components/accounts/parts";
import { previewOf } from "@/lib/accounts/drafts";
import { creditLeft, stateLabel } from "@/lib/accounts/gst";
import { issueProblems } from "@/lib/accounts/input";
import { docHref, KINDS, kindFromSlug } from "@/lib/accounts/types";
import { clientCredit, creditNotes, getBank, getClient, getConversion, getDocRow, getDocument, getSettings, listEmails, partsOfCredit, partsOfInvoice } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";
import { can } from "@/lib/staff/roles";

export const metadata: Metadata = { title: { absolute: "Document | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const EMAIL_STATUS = { sent: "Sent", failed: "Not sent", sending: "No answer yet" } as const;

export default async function DocumentPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const me = await requireStaff("accounts:read");
  const { kind, id } = await params;
  const doc = await getDocument(id);
  if (!doc || doc.kind !== kindFromSlug(kind)) notFound();
  const write = can(me.role, "accounts:write");
  const draft = doc.status === "draft";
  const issuedInvoice = doc.kind === "invoice" && doc.status === "issued";
  const [row, current, conversion, source, emails, parts, notes, credit] = await Promise.all([
    getDocRow(doc.id),
    draft ? Promise.all([getSettings(), getBank(), getClient(doc.client_id)]) : null,
    doc.kind === "quote" || doc.kind === "proforma" ? getConversion(doc.id) : null,
    doc.source_id ? getDocument(doc.source_id) : null,
    listEmails(doc.id),
    issuedInvoice ? partsOfInvoice(doc.id) : doc.kind === "credit_note" && doc.status === "issued" ? partsOfCredit(doc.id) : [],
    issuedInvoice ? creditNotes(doc.id) : [],
    issuedInvoice ? clientCredit(doc.client_id) : null,
  ]);
  if (!row) notFound();
  const issuedNotes = notes.filter((n) => n.status === "issued");
  const settled = parts.length > 0 || issuedNotes.length > 0;
  const canCredit = issuedInvoice && creditLeft(doc.lines, issuedNotes.map((n) => n.lines)).some((l) => l.taxable > 0);
  const [settings, bank, client] = current ?? [];
  const shown = settings && bank && client ? previewOf(doc, client, settings, bank) : doc;
  const problems = settings && client ? issueProblems(doc, settings, client) : [];
  const info = KINDS[doc.kind];
  const saved = Boolean(doc.status === "cancelled" ? doc.cancelled_pdf_path : doc.pdf_path);
  const history = [
    [`Started by ${doc.created_by_name ?? "someone"}`, doc.created_at],
    ...(doc.issued_at ? [[`Issued by ${doc.issued_by_name}`, doc.issued_at]] : []),
    ...(doc.cancelled_at ? [[`Cancelled by ${doc.cancelled_by_name}: ${doc.cancel_reason}`, doc.cancelled_at]] : []),
  ] as [string, string][];

  return (
    <>
      <PageHead title={doc.number ?? `Draft ${info.one.toLowerCase()}`} back={{ href: `/admin/accounts/${info.slug}`, label: info.many }}>
        <StatusPill status={row.state} />
      </PageHead>

      {/* On a phone: actions, the document, then its history. On a wide screen the document sits beside both. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
        <div className="order-2 min-w-0 space-y-6 lg:order-1 lg:row-span-2">
          <DocView doc={shown} />
          {issuedInvoice && <InvoiceMoney row={row} parts={parts} notes={notes} credit={credit?.[doc.currency] ?? 0} canCredit={canCredit} write={write} />}
          {doc.kind === "credit_note" && doc.status === "issued" && <CreditUse doc={doc} parts={parts} />}
          {doc.status === "issued" && write && doc.kind === "invoice" && (
            <p className="text-sm text-muted">
              {settled ? "This invoice can't be cancelled because it has a payment or credit note. To reduce it, make a credit note. To undo a payment, open it and reverse it." : "If this invoice is already in a GST return, make a credit note instead of cancelling it. If you're not sure, ask your CA."}
            </p>
          )}
          {doc.status === "issued" && write && !(issuedInvoice && settled) && <CancelForm doc={{ id: doc.id, kind: doc.kind, version: doc.version }} />}
        </div>

        <div className="order-1 lg:order-2">
          <Card>
            <div className="space-y-4">
              {draft && write && problems.length > 0 && (
                <div>
                  <p className="text-sm font-semibold text-fg">Before this can be issued</p>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-body">
                    {problems.map((p) => <li key={p}>{p}</li>)}
                  </ul>
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    <Link href="/admin/accounts/settings" className="text-accent hover:underline">Settings</Link>
                    <Link href={`/admin/accounts/clients/${doc.client_id}`} className="text-accent hover:underline">Client</Link>
                  </p>
                </div>
              )}
              {draft && write && client && doc.kind !== "credit_note" && doc.tax_mode !== "none" && client.country === "IN" && doc.place_of_supply !== client.state_code && (
                <Note tone="warning">The place of supply is {stateLabel(doc.place_of_supply)}, but the client is in {stateLabel(client.state_code)}. Check that&apos;s what you want.</Note>
              )}
              {draft && write && <IssueForm doc={{ id: doc.id, kind: doc.kind, version: doc.version }} ready={problems.length === 0} />}
              {doc.status === "issued" && (doc.kind === "quote" || doc.kind === "proforma") && !conversion && write && <ConvertForm doc={{ id: doc.id, kind: doc.kind, version: doc.version }} />}
              {conversion && (
                <p className="text-sm text-body">
                  Turned into <Link href={docHref(conversion)} className="text-accent hover:underline">{conversion.number ? `invoice ${conversion.number}` : "a draft invoice"}</Link>.
                </p>
              )}
              {source && (
                <p className="text-sm text-body">
                  Made from <Link href={docHref(source)} className="text-accent hover:underline">{source.number}</Link>.
                </p>
              )}
              {doc.recurring_id && (
                <p className="text-sm text-body">
                  Made by a <Link href={`/admin/accounts/recurring/${doc.recurring_id}`} className="text-accent hover:underline">recurring invoice</Link>.
                </p>
              )}
              <PdfPanel key={doc.status} doc={shown} saved={saved} canWrite={write} />
              {draft && write && (
                <div className="flex flex-wrap items-start gap-2">
                  <Link href={docHref(doc, "/edit")} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold text-fg hover:border-accent">
                    <Pencil aria-hidden className="size-4" /> Edit
                  </Link>
                  <DeleteDraftForm doc={{ id: doc.id, kind: doc.kind, version: doc.version }} />
                </div>
              )}
              {doc.kind === "invoice" && doc.status !== "cancelled" && !doc.recurring_id && write && (
                <Link href={`/admin/accounts/recurring/new?invoice=${doc.id}`} className={pill}>
                  <Repeat aria-hidden className="size-4" /> Repeat this invoice
                </Link>
              )}
              {doc.status === "issued" && write && saved && (
                <Link href={docHref(doc, "/send")} className={pill}>
                  <Mail aria-hidden className="size-4" /> Email to client
                </Link>
              )}
            </div>
          </Card>
        </div>
        <div className="order-3">
          <Card title="History">
            <ul className="space-y-3 text-sm">
              {history.map(([what, when]) => (
                <li key={what}>
                  <p className="break-words text-fg">{what}</p>
                  <p className="text-xs text-muted">{fmtIst(when)}</p>
                </li>
              ))}
              {emails.map((e) => (
                <li key={e.id}>
                  <p className="break-words text-fg">
                    Email to {e.to_email}: {EMAIL_STATUS[e.status]}
                  </p>
                  {e.error && <p className="text-xs text-danger">{e.error}</p>}
                  <p className="text-xs text-muted">
                    {e.sent_by_name} · {fmtIst(e.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
