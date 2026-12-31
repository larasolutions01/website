import Link from "next/link";
import { Note } from "@/components/admin/ui";
import { creditLeft, type CreditLine } from "@/lib/accounts/gst";
import { plainAmount } from "@/lib/accounts/money";
import { creditDeadline } from "@/lib/accounts/periods";
import { docHref, fmtDate, todayIst, type Doc } from "@/lib/accounts/types";
import { creditNotes, getDocument } from "@/lib/server/accounts/store";
import { CreditForm } from "./CreditForm";
import { PageHead } from "./parts";

/** A new credit note for an invoice, or a draft of one. The page checks access before showing this. */
export async function CreditNoteEditor({ invoiceId, draft }: { invoiceId: string; draft?: Doc }) {
  const invoice = await getDocument(invoiceId);
  if (!invoice || invoice.kind !== "invoice" || invoice.status !== "issued") {
    return (
      <>
        <PageHead title="New credit note" back={{ href: "/admin/accounts/credit-notes", label: "Credit notes" }} />
        <Note>A credit note reduces one issued invoice. Open that invoice from <Link href="/admin/accounts/invoices" className="text-accent hover:underline">Invoices</Link>, then press Make credit note.</Note>
      </>
    );
  }
  const left = creditLeft(invoice.lines, (await creditNotes(invoice.id)).filter((n) => n.status === "issued").map((n) => n.lines));
  const before = (draft?.lines ?? []) as CreditLine[];
  const start = {
    reason: draft?.reason ?? "",
    notes: draft?.notes ?? "",
    parts: left.map((_, i) => {
      const line = before.find((l) => l.of === i);
      return line ? plainAmount(line.taxable) : "";
    }),
  };
  const deadline = creditDeadline(invoice.issue_date!);
  const { id, currency, fx_micro, place_of_supply, pay_igst, tax_mode, lines } = invoice;
  return (
    <>
      <PageHead title={draft ? "Edit draft credit note" : `Credit note for ${invoice.number}`} back={draft ? { href: docHref(draft), label: "Back without saving" } : { href: docHref(invoice), label: `Invoice ${invoice.number}` }} />
      <p className="mb-4 text-sm text-body">For {invoice.client_snapshot?.name}, against invoice {invoice.number} of {fmtDate(invoice.issue_date)}. GST follows that invoice.</p>
      {tax_mode !== "none" && todayIst() > deadline && (
        <div className="mb-5">
          <Note tone="warning">The last date to put a credit note for this invoice in a GST return was {fmtDate(deadline)}, or earlier if that year&apos;s annual return was already filed. You can still make one, but the GST on it may not be reduced. Ask your CA first.</Note>
        </div>
      )}
      {left.some((l) => l.taxable > 0) ? <CreditForm id={draft?.id} version={draft?.version} invoice={{ id, currency, fx_micro, place_of_supply, pay_igst, tax_mode, lines }} left={left} start={start} /> : <Note>This invoice has already been credited in full.</Note>}
    </>
  );
}
