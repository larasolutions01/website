import type { Metadata } from "next";
import { Note } from "@/components/admin/ui";
import { RefundForm } from "@/components/accounts/MoneyForms";
import { ClientPicker, PageHead } from "@/components/accounts/parts";
import { isCurrency, type Currency } from "@/lib/accounts/money";
import { todayIst } from "@/lib/accounts/types";
import { clientChoices, clientCredit, getClient } from "@/lib/server/accounts/store";
import { requireStaff } from "@/lib/server/staff/access";

export const metadata: Metadata = { title: { absolute: "Record refund | LARA Admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function RefundPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaff("accounts:write");
  const sp = await searchParams;
  const [client, choices] = await Promise.all([getClient(sp.client ?? ""), clientChoices()]);
  const credit = client ? await clientCredit(client.id) : {};
  const has = (Object.keys(credit) as Currency[]).filter((c) => credit[c]! > 0);
  const currency = isCurrency(sp.currency) ? sp.currency : client ? (has.includes(client.currency) ? client.currency : (has[0] ?? client.currency)) : "INR";
  const unused = credit[currency] ?? 0;
  return (
    <>
      <PageHead title="Record refund" back={{ href: "/admin/accounts/payments", label: "Payments" }} />
      <ClientPicker action="/admin/accounts/payments/refund" client={client} choices={choices} currency={client ? currency : null} label="Who did you refund?" />
      {client &&
        (unused > 0 ? (
          <RefundForm key={`${client.id}${currency}`} id={crypto.randomUUID()} client={client.id} currency={currency} today={todayIst()} credit={unused} />
        ) : (
          <Note>This client has no unused credit in {currency}, so there is nothing to refund. Credit comes from a payment that was more than the invoices, or from a credit note on an invoice already paid.</Note>
        ))}
    </>
  );
}
