import type { Metadata } from "next";
import { Note } from "@/components/admin/ui";
import { PaymentForm } from "@/components/accounts/MoneyForms";
import { ClientPicker, PageHead } from "@/components/accounts/parts";
import { formatMoney, isCurrency } from "@/lib/accounts/money";
import { todayIst } from "@/lib/accounts/types";
import { clientChoices, clientCredit, getClient, getDocRow, openInvoices } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Record payment | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function NewPaymentPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("accounts:write");
  const sp = await searchParams;
  const invoice = sp.invoice ? await getDocRow(sp.invoice) : null;
  const [client, choices] = await Promise.all([getClient(invoice?.client_id ?? sp.client ?? ""), clientChoices()]);
  const [open, credit] = client ? await Promise.all([openInvoices(client.id), clientCredit(client.id)]) : [[], {}];
  // The currency asked for, or the client's usual one, or the one they owe us in.
  const usual = client && (open.some((i) => i.currency === client.currency) || !open.length ? client.currency : open[0]!.currency);
  const currency = invoice?.currency ?? (isCurrency(sp.currency) ? sp.currency : (usual ?? "INR"));
  const others = [...new Set(open.map((i) => i.currency))].filter((c) => c !== currency);
  const unused = credit[currency] ?? 0;
  return (
    <>
      <PageHead title="Record payment" back={invoice ? { href: `/admin/accounts/invoices/${invoice.id}`, label: `Invoice ${invoice.number}` } : { href: "/admin/accounts/payments", label: "Payments" }} />
      <ClientPicker action="/admin/accounts/payments/new" client={client} choices={choices} currency={client ? currency : null} label="Who paid?" />
      {client && (
        <>
          {others.length > 0 && (
            <div className="mb-4">
              <Note>This client also has unpaid invoices in {others.join(" and ")}. Change the currency above to record a payment for those.</Note>
            </div>
          )}
          {unused > 0 && (
            <div className="mb-4">
              <Note>This client already has {formatMoney(unused, currency)} of unused credit. To use it, open the invoice and press Use credit. Don&apos;t enter it again here.</Note>
            </div>
          )}
          <PaymentForm key={`${client.id}${currency}`} id={crypto.randomUUID()} client={client.id} currency={currency} today={todayIst()} open={open.filter((i) => i.currency === currency)} start={invoice?.id} />
        </>
      )}
    </>
  );
}
